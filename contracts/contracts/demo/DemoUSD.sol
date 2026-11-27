// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice TESTNET / TEST ONLY stablecoin with an open faucet. Used by the tests,
///         and on the testnet only if you choose not to use the fest's fUSD.
contract DemoUSD is ERC20 {
    uint256 public constant MAX_MINT = 1_000_000 * 1e6;

    error MintTooLarge();

    constructor() ERC20("Lattice Demo USD", "dUSD") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Anyone may mint up to 1,000,000 dUSD per call. It has no value.
    function mint(address to, uint256 amount) external {
        if (amount > MAX_MINT) revert MintTooLarge();
        _mint(to, amount);
    }
}
