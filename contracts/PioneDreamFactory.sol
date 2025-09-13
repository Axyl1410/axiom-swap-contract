// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {PioneDreamPair} from "./PioneDreamPair.sol";

/// @title PioneDreamFactory
/// @notice Factory contract to deploy and manage liquidity pools (pairs).
/// @dev Compatible with BridgedToken and standard ERC20 tokens
contract PioneDreamFactory {
    address public feeTo; // Address to receive protocol fees
    address public feeToSetter; // Address that can change feeTo

    mapping(address => mapping(address => address)) public getPair;
    address[] public allPairs;

    event PairCreated(
        address indexed token0,
        address indexed token1,
        address pair,
        uint
    );

    constructor(address _feeToSetter) {
        feeToSetter = _feeToSetter;
    }

    /// @notice Returns the number of liquidity pools created.
    function allPairsLength() external view returns (uint) {
        return allPairs.length;
    }

    /// @notice Creates a liquidity pool for a given pair of tokens.
    /// @param tokenA The address of the first token.
    /// @param tokenB The address of the second token.
    /// @return pair The address of the newly created pair contract.
    /// @dev Works with both standard ERC20 and BridgedToken
    function createPair(
        address tokenA,
        address tokenB
    ) external returns (address pair) {
        require(tokenA != tokenB, "PioneFactory: IDENTICAL_ADDRESSES");
        (address token0, address token1) = tokenA < tokenB
            ? (tokenA, tokenB)
            : (tokenB, tokenA);
        require(token0 != address(0), "PioneFactory: ZERO_ADDRESS");
        require(
            getPair[token0][token1] == address(0),
            "PioneFactory: PAIR_EXISTS"
        );

        // Deploy pair contract using create2 for deterministic addresses
        bytes memory bytecode = type(PioneDreamPair).creationCode;
        bytes32 salt = keccak256(abi.encodePacked(token0, token1));
        assembly {
            pair := create2(0, add(bytecode, 32), mload(bytecode), salt)
        }

        PioneDreamPair(pair).initialize(token0, token1);

        getPair[token0][token1] = pair;
        getPair[token1][token0] = pair; // Allow lookup in either order
        allPairs.push(pair);
        emit PairCreated(token0, token1, pair, allPairs.length);
    }

    /// @notice Sets the address that receives protocol fees.
    /// @param _feeTo The new address for protocol fees.
    function setFeeTo(address _feeTo) external {
        require(msg.sender == feeToSetter, "PioneFactory: FORBIDDEN");
        feeTo = _feeTo;
    }

    /// @notice Transfers ownership of the feeToSetter role.
    /// @param _feeToSetter The new address for the feeToSetter role.
    function setFeeToSetter(address _feeToSetter) external {
        require(msg.sender == feeToSetter, "PioneFactory: FORBIDDEN");
        feeToSetter = _feeToSetter;
    }
}
