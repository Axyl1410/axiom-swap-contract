// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Example ERC20 token for bridge demos
/// @notice Simplified token with restricted mint and optional burn for tests.
/// @dev Kept minimal to avoid changing existing deployment scripts & tests.
contract Token is ERC20, ERC20Burnable, Ownable {
    constructor() ERC20("Token", "TKN") Ownable(msg.sender) {
        _mint(msg.sender, 1_000_000 ether);
    }

    /// @notice Mint new tokens (owner only). In production you would transfer ownership to a governance or bridge controller if needed.
    function mint(address to, uint256 amount) external onlyOwner {
        require(to != address(0), "zero to");
        _mint(to, amount);
    }
}
