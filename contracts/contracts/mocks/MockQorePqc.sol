// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// @notice TEST ONLY. Stand-in for QoreChain's PQC precompiles on Hardhat's
///         simulated EVM, which has none. The tests copy this code to
///         0x...0a01 and 0x...0a02 with `hardhat_setCode`.
///
///         A "signature" is valid here when it equals
///         keccak256("mock-ml-dsa-87" ++ pubkey ++ message), so the tests can
///         still check that the contract binds the right key and message.
///         Real ML-DSA-87 verification runs on the testnet (`npm run payroll -- selftest`).
contract MockQorePqc {
    struct Key {
        bool registered;
        uint8 algorithmId;
        bytes pubkey;
        bool proven;
    }

    mapping(address => Key) internal keys;

    function setKey(address account, bool registered, uint8 algorithmId, bytes calldata pubkey, bool proven) external {
        keys[account] = Key(registered, algorithmId, pubkey, proven);
    }

    function pqcKeyStatus(address account) external view returns (bool, uint8, bytes memory, bool) {
        Key storage k = keys[account];
        return (k.registered, k.algorithmId, k.pubkey, k.proven);
    }

    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        pure
        returns (bool)
    {
        return keccak256(signature)
            == keccak256(abi.encodePacked(keccak256(abi.encodePacked("mock-ml-dsa-87", pubkey, message))));
    }
}
