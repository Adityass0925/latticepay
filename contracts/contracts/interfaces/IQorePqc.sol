// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// @title QoreChain post-quantum precompiles
/// @notice Active on the qorechain-diana testnet (EVM chain id 9800):
///   - 0x...0a01 `pqcVerify`    ML-DSA-87 (FIPS 204) signature verification
///   - 0x...0a02 `pqcKeyStatus` the ML-DSA-87 key an account registered on chain
/// Source: https://docs.qorechain.io/developer-guide/evm-precompiles
interface IQorePqc {
    /// @param pubkey    2592-byte ML-DSA-87 public key
    /// @param signature 4627-byte ML-DSA-87 signature
    /// @param message   the exact signed bytes
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool valid);

    /// @return registered       whether the account has a PQC key on chain
    /// @return algorithmId      1 = ML-DSA-87 (named Dilithium5 on chain)
    /// @return pubkey           the registered public key
    /// @return possessionProven whether registration carried a proof of possession
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}
