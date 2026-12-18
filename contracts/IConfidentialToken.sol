// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";

/// @title IConfidentialToken — production payment integration point.
/// @notice QuietBid's demo escrow is a mock encrypted-credit ledger inside
///         QuietBid.sol (no real value). For production on BNB Chain, escrow
///         should hold an ERC-7984 confidential token such as cUSDT: the
///         client wraps USDT into its confidential form, approves QuietBid as
///         operator, and releasePayment performs a confidentialTransfer of
///         the encrypted winning amount to the winner. This interface records
///         the exact surface that integration needs; it is intentionally not
///         wired to any live token address in this build, because the BSC
///         testnet cUSDT wrapper address must be taken from Zama's official
///         registry/docs at deploy time, never guessed.
interface IConfidentialToken {
    /// @notice Move an encrypted amount; returns the amount actually moved
    ///         (ERC-7984 transfers may move less if balance is insufficient).
    function confidentialTransfer(address to, euint64 amount) external returns (euint64 transferred);

    /// @notice Move an encrypted amount from an account that set the caller
    ///         as operator, using a fresh encrypted input + proof.
    function confidentialTransferFrom(
        address from,
        address to,
        externalEuint64 encAmount,
        bytes calldata inputProof
    ) external returns (euint64 transferred);

    /// @notice Encrypted balance handle for an account (ACL-gated decryption).
    function confidentialBalanceOf(address account) external view returns (euint64);

    /// @notice Grant an operator permission to move funds until `until`.
    function setOperator(address operator, uint48 until) external;
}
