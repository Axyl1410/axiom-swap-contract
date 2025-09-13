// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @title PioneDreamPair
/// @notice A single liquidity pool for a pair of ERC20 tokens.
contract PioneDreamPair is ERC20, ERC20Permit {
    uint public constant MINIMUM_LIQUIDITY = 10 ** 3;

    address public factory;
    address public token0;
    address public token1;

    uint112 private reserve0; // uses 112 bits, leaves 112 bits for reserve1
    uint112 private reserve1; // uses 112 bits, leaves 32 bits for blockTimestampLast
    uint32 private blockTimestampLast; // last block timestamp

    uint public price0CumulativeLast;
    uint public price1CumulativeLast;
    uint public kLast; // k = reserve0 * reserve1

    // Fee is 0.3%, represented as 3/1000
    uint private constant FEE_NUMERATOR = 3;
    uint private constant FEE_DENOMINATOR = 1000;

    /// @notice Returns the reserves of the pair
    function getReserves() external view returns (uint112, uint112, uint32) {
        return (reserve0, reserve1, blockTimestampLast);
    }

    event Mint(address indexed sender, uint amount0, uint amount1);
    event Burn(
        address indexed sender,
        uint amount0,
        uint amount1,
        address indexed to
    );
    event Swap(
        address indexed sender,
        uint amount0In,
        uint amount1In,
        uint amount0Out,
        uint amount1Out,
        address indexed to
    );
    event Sync(uint112 reserve0, uint112 reserve1);

    constructor() ERC20("PioneDream LP", "P-LP") ERC20Permit("PioneDream LP") {
        factory = msg.sender;
    }

    // called once by the factory at time of deployment
    function initialize(address _token0, address _token1) external {
        require(msg.sender == factory, "PionePair: FORBIDDEN");
        token0 = _token0;
        token1 = _token1;
    }

    // update reserves and, on the first call per block, price accumulators
    function _update(
        uint _reserve0,
        uint _reserve1,
        uint112 _reserve0_112,
        uint112 _reserve1_112
    ) private {
        require(
            _reserve0 <= type(uint112).max && _reserve1 <= type(uint112).max,
            "PionePair: OVERFLOW"
        );
        uint32 blockTimestamp = uint32(block.timestamp % 2 ** 32);
        uint32 timeElapsed = blockTimestamp - blockTimestampLast;
        if (timeElapsed > 0 && reserve0 != 0 && reserve1 != 0) {
            price0CumulativeLast += (uint(reserve1) * timeElapsed) / reserve0;
            price1CumulativeLast += (uint(reserve0) * timeElapsed) / reserve1;
        }
        reserve0 = _reserve0_112;
        reserve1 = _reserve1_112;
        blockTimestampLast = blockTimestamp;
        emit Sync(reserve0, reserve1);
    }

    function _safeTransfer(address token, address to, uint value) private {
        (bool success, bytes memory data) = token.call(
            abi.encodeWithSignature("transfer(address,uint256)", to, value)
        );
        require(
            success && (data.length == 0 || abi.decode(data, (bool))),
            "PionePair: TRANSFER_FAILED"
        );
    }

    /// @notice Add liquidity to the pool.
    function mint(address to) external returns (uint liquidity) {
        (uint112 _reserve0, uint112 _reserve1, ) = (
            reserve0,
            reserve1,
            blockTimestampLast
        );
        uint balance0 = IERC20(token0).balanceOf(address(this));
        uint balance1 = IERC20(token1).balanceOf(address(this));
        uint amount0 = balance0 - _reserve0;
        uint amount1 = balance1 - _reserve1;

        uint _totalSupply = totalSupply();
        if (_totalSupply == 0) {
            liquidity = sqrt(amount0 * amount1) - MINIMUM_LIQUIDITY;
            _mint(address(0xdead), MINIMUM_LIQUIDITY); // lock minimum liquidity to dead address
        } else {
            require(
                _reserve0 > 0 && _reserve1 > 0,
                "PionePair: INSUFFICIENT_RESERVES"
            );
            liquidity = min(
                (amount0 * _totalSupply) / _reserve0,
                (amount1 * _totalSupply) / _reserve1
            );
        }
        require(liquidity > 0, "PionePair: INSUFFICIENT_LIQUIDITY_MINTED");
        _mint(to, liquidity);

        _update(balance0, balance1, uint112(balance0), uint112(balance1));
        emit Mint(msg.sender, amount0, amount1);
    }

    /// @notice Remove liquidity from the pool.
    function burn(address to) external returns (uint amount0, uint amount1) {
        (uint112 _reserve0, uint112 _reserve1, ) = (
            reserve0,
            reserve1,
            blockTimestampLast
        );
        address _token0 = token0;
        address _token1 = token1;
        uint balance0 = IERC20(_token0).balanceOf(address(this));
        uint balance1 = IERC20(_token1).balanceOf(address(this));
        uint liquidity = balanceOf(address(this));

        uint _totalSupply = totalSupply();
        amount0 = (liquidity * balance0) / _totalSupply;
        amount1 = (liquidity * balance1) / _totalSupply;
        require(
            amount0 > 0 && amount1 > 0,
            "PionePair: INSUFFICIENT_LIQUIDITY_BURNED"
        );
        _burn(address(this), liquidity);
        _safeTransfer(_token0, to, amount0);
        _safeTransfer(_token1, to, amount1);

        balance0 = IERC20(_token0).balanceOf(address(this));
        balance1 = IERC20(_token1).balanceOf(address(this));

        _update(balance0, balance1, uint112(balance0), uint112(balance1));
        emit Burn(msg.sender, amount0, amount1, to);
    }

    /// @notice Swap tokens.
    function swap(
        uint amount0Out,
        uint amount1Out,
        address to,
        bytes calldata /*data*/
    ) external {
        require(
            amount0Out > 0 || amount1Out > 0,
            "PionePair: INSUFFICIENT_OUTPUT_AMOUNT"
        );
        (uint112 _reserve0, uint112 _reserve1, ) = (
            reserve0,
            reserve1,
            blockTimestampLast
        );
        require(
            amount0Out < _reserve0 && amount1Out < _reserve1,
            "PionePair: INSUFFICIENT_LIQUIDITY"
        );

        uint balance0;
        uint balance1;
        {
            address _token0 = token0;
            address _token1 = token1;
            require(to != _token0 && to != _token1, "PionePair: INVALID_TO");
            if (amount0Out > 0) _safeTransfer(_token0, to, amount0Out);
            if (amount1Out > 0) _safeTransfer(_token1, to, amount1Out);
            // Can add optional callback logic here using `data`

            balance0 = IERC20(_token0).balanceOf(address(this));
            balance1 = IERC20(_token1).balanceOf(address(this));
        }
        uint amount0In = balance0 > _reserve0 - amount0Out
            ? balance0 - (_reserve0 - amount0Out)
            : 0;
        uint amount1In = balance1 > _reserve1 - amount1Out
            ? balance1 - (_reserve1 - amount1Out)
            : 0;
        require(
            amount0In > 0 || amount1In > 0,
            "PionePair: INSUFFICIENT_INPUT_AMOUNT"
        );
        {
            // Apply fee
            uint balance0Adjusted = (balance0 * FEE_DENOMINATOR) -
                (amount0In * FEE_NUMERATOR);
            uint balance1Adjusted = (balance1 * FEE_DENOMINATOR) -
                (amount1In * FEE_NUMERATOR);
            require(
                balance0Adjusted * balance1Adjusted >=
                    uint(_reserve0) * uint(_reserve1) * (FEE_DENOMINATOR ** 2),
                "PionePair: K"
            );
        }

        _update(balance0, balance1, uint112(balance0), uint112(balance1));
        emit Swap(msg.sender, amount0In, amount1In, amount0Out, amount1Out, to);
    }

    // Helper functions for math
    function min(uint x, uint y) private pure returns (uint) {
        return x < y ? x : y;
    }

    function sqrt(uint y) private pure returns (uint z) {
        if (y > 3) {
            z = y;
            uint x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }
}
