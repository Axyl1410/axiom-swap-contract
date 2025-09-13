// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "./PioneDreamPair.sol";
import "./PioneDreamFactory.sol";

/// @title PioneDreamRouter
/// @notice Router contract for interacting with the PioneDream DEX.
/// Handles swaps, adding/removing liquidity.
/// @dev Compatible with BridgedToken and wrapped tokens from bridge system
contract PioneDreamRouter {
    address public immutable factory;
    address public immutable WETH; // Wrapped native token (e.g., WETH, WBNB)

    // Fee constants (must match Pair)
    uint private constant FEE_NUMERATOR = 3;
    uint private constant FEE_DENOMINATOR = 1000;

    constructor(address _factory, address _WETH) {
        factory = _factory;
        WETH = _WETH;
    }

    receive() external payable {}

    // Internal function to add liquidity
    function _addLiquidity(
        address tokenA,
        address tokenB,
        uint amountADesired,
        uint amountBDesired,
        uint amountAMin,
        uint amountBMin
    ) internal returns (uint amountA, uint amountB) {
        // Create pair if it doesn't exist
        if (PioneDreamFactory(factory).getPair(tokenA, tokenB) == address(0)) {
            PioneDreamFactory(factory).createPair(tokenA, tokenB);
        }
        address pairAddress = PioneDreamFactory(factory).getPair(
            tokenA,
            tokenB
        );
        (uint reserveA, uint reserveB) = _getReserves(
            tokenA,
            tokenB,
            pairAddress
        );

        if (reserveA == 0 && reserveB == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            uint amountBOptimal = quote(amountADesired, reserveA, reserveB);
            if (amountBOptimal <= amountBDesired) {
                require(
                    amountBOptimal >= amountBMin,
                    "Router: INSUFFICIENT_B_AMOUNT"
                );
                (amountA, amountB) = (amountADesired, amountBOptimal);
            } else {
                uint amountAOptimal = quote(amountBDesired, reserveB, reserveA);
                require(
                    amountAOptimal <= amountADesired,
                    "Router: INSUFFICIENT_A_AMOUNT"
                ); // Should not fail
                require(
                    amountAOptimal >= amountAMin,
                    "Router: INSUFFICIENT_A_AMOUNT"
                );
                (amountA, amountB) = (amountAOptimal, amountBDesired);
            }
        }
    }

    /// @notice Add liquidity to a token pair pool.
    function addLiquidity(
        address tokenA,
        address tokenB,
        uint amountADesired,
        uint amountBDesired,
        uint amountAMin,
        uint amountBMin,
        address to,
        uint deadline
    ) external returns (uint amountA, uint amountB, uint liquidity) {
        require(block.timestamp <= deadline, "Router: EXPIRED");
        (amountA, amountB) = _addLiquidity(
            tokenA,
            tokenB,
            amountADesired,
            amountBDesired,
            amountAMin,
            amountBMin
        );

        address pair = PioneDreamFactory(factory).getPair(tokenA, tokenB);
        // Transfer tokens from user to the pair
        IERC20(tokenA).transferFrom(msg.sender, pair, amountA);
        IERC20(tokenB).transferFrom(msg.sender, pair, amountB);

        liquidity = PioneDreamPair(pair).mint(to);
    }

    // Core swap logic
    function _swap(
        uint[] memory amounts,
        address[] memory path,
        address _to
    ) internal {
        for (uint i = 0; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            address pairAddress = PioneDreamFactory(factory).getPair(
                input,
                output
            );
            (uint reserveIn, uint reserveOut) = _getReserves(
                input,
                output,
                pairAddress
            );
            uint amountIn = amounts[i];
            uint amountOut = getAmountOut(amountIn, reserveIn, reserveOut);
            amounts[i + 1] = amountOut;
            (uint amount0Out, uint amount1Out) = input < output
                ? (uint(0), amountOut)
                : (amountOut, uint(0));
            address to = i < path.length - 2
                ? PioneDreamFactory(factory).getPair(output, path[i + 2])
                : _to;
            PioneDreamPair(pairAddress).swap(
                amount0Out,
                amount1Out,
                to,
                new bytes(0)
            );
        }
    }

    /// @notice Swap an exact amount of input tokens for as many output tokens as possible.
    function swapExactTokensForTokens(
        uint amountIn,
        uint amountOutMin,
        address[] calldata path,
        address to,
        uint deadline
    ) external returns (uint[] memory amounts) {
        require(block.timestamp <= deadline, "Router: EXPIRED");
        amounts = new uint[](path.length);
        amounts[0] = amountIn;
        // Calculate all output amounts
        for (uint i = 0; i < path.length - 1; i++) {
            (uint reserveIn, uint reserveOut) = _getReserves(
                path[i],
                path[i + 1],
                PioneDreamFactory(factory).getPair(path[i], path[i + 1])
            );
            amounts[i + 1] = getAmountOut(amounts[i], reserveIn, reserveOut);
        }
        require(
            amounts[amounts.length - 1] >= amountOutMin,
            "Router: INSUFFICIENT_OUTPUT_AMOUNT"
        );

        // Transfer the input token from the user to the first pair
        IERC20(path[0]).transferFrom(
            msg.sender,
            PioneDreamFactory(factory).getPair(path[0], path[1]),
            amounts[0]
        );

        _swap(amounts, path, to);
    }

    // **** LIBRARY FUNCTIONS ****
    function _getReserves(
        address tokenA,
        address tokenB,
        address pairAddress
    ) internal view returns (uint reserveA, uint reserveB) {
        (address token0, ) = tokenA < tokenB
            ? (tokenA, tokenB)
            : (tokenB, tokenA);
        (uint reserve0, uint reserve1, ) = PioneDreamPair(pairAddress)
            .getReserves();
        (reserveA, reserveB) = tokenA == token0
            ? (reserve0, reserve1)
            : (reserve1, reserve0);
    }

    /// @notice Given an input amount of an asset and pair reserves, returns the maximum output amount of the other asset
    function getAmountOut(
        uint amountIn,
        uint reserveIn,
        uint reserveOut
    ) public pure returns (uint amountOut) {
        require(amountIn > 0, "Router: INSUFFICIENT_INPUT_AMOUNT");
        require(
            reserveIn > 0 && reserveOut > 0,
            "Router: INSUFFICIENT_LIQUIDITY"
        );
        uint amountInWithFee = amountIn * (FEE_DENOMINATOR - FEE_NUMERATOR);
        uint numerator = amountInWithFee * reserveOut;
        uint denominator = (reserveIn * FEE_DENOMINATOR) + amountInWithFee;
        amountOut = numerator / denominator;
    }

    /// @notice Remove liquidity from a token pair pool.
    function removeLiquidity(
        address tokenA,
        address tokenB,
        uint liquidity,
        uint amountAMin,
        uint amountBMin,
        address to,
        uint deadline
    ) external returns (uint amountA, uint amountB) {
        require(block.timestamp <= deadline, "Router: EXPIRED");
        address pair = PioneDreamFactory(factory).getPair(tokenA, tokenB);
        require(pair != address(0), "Router: PAIR_NOT_EXISTS");

        // Transfer LP tokens from user to pair
        IERC20(pair).transferFrom(msg.sender, pair, liquidity);

        // Burn LP tokens and get back underlying tokens
        (uint amount0, uint amount1) = PioneDreamPair(pair).burn(to);

        // Sort amounts based on token order
        (amountA, amountB) = tokenA < tokenB
            ? (amount0, amount1)
            : (amount1, amount0);

        require(amountA >= amountAMin, "Router: INSUFFICIENT_A_AMOUNT");
        require(amountB >= amountBMin, "Router: INSUFFICIENT_B_AMOUNT");
    }

    /// @notice Calculates the equivalent amount of one token for a given amount of another token based on pool reserves.
    function quote(
        uint amountA,
        uint reserveA,
        uint reserveB
    ) public pure returns (uint amountB) {
        require(amountA > 0, "Router: INSUFFICIENT_AMOUNT");
        require(reserveA > 0 && reserveB > 0, "Router: INSUFFICIENT_LIQUIDITY");
        amountB = (amountA * reserveB) / reserveA;
    }
}
