// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice TEST ONLY. A hostile ERC-20 that calls back into another contract when it pays
///         `hookOn`, the way an ERC-777-style or malicious token (or a contract payout
///         address) could. Used to show LatticePayroll cannot be re-entered while it
///         moves tokens (audit stage 2, finding 1).
contract ReentrantToken is ERC20 {
    address public hookOn; // when tokens are sent to this address...
    address public hookTarget; // ...call this contract...
    bytes public hookData; // ...with this calldata, once.

    constructor() ERC20("Hook USD", "hUSD") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address on, address target, bytes calldata data) external {
        hookOn = on;
        hookTarget = target;
        hookData = data;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (to == hookOn && hookTarget != address(0)) {
            address target = hookTarget;
            hookTarget = address(0); // one shot
            (bool ok, bytes memory ret) = target.call(hookData);
            if (!ok) {
                // bubble the callee's revert reason
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
        }
    }
}
