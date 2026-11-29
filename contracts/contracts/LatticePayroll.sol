// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {IQorePqc} from "./interfaces/IQorePqc.sol";

/// @title LatticePayroll
/// @notice Stablecoin payroll that streams salaries every second and survives
///         "Q-Day" (the day a quantum computer can recover secp256k1 keys).
///
/// Security model, in one table:
///
///   | Action                                   | Who authorises it                         |
///   |------------------------------------------|-------------------------------------------|
///   | fund the payroll                         | anyone                                    |
///   | claim earned salary (paid to payout addr)| anyone (relayer friendly)                 |
///   | withdraw up to the daily limit           | employer's classical key (bounded loss)   |
///   | lockdown (freeze limited withdrawals)    | employer's classical key (safe direction) |
///   | add employee / change salary / remove    | employer's account AND ML-DSA-87 signature|
///   | withdraw any amount of the free treasury | employer's account AND ML-DSA-87 signature|
///   | change the daily limit / unlock          | employer's account AND ML-DSA-87 signature|
///   | change where an employee is paid         | that EMPLOYEE's ML-DSA-87 signature       |
///   |                                          | (anyone may relay it: no gas or window    |
///   |                                          | needed by the employee)                   |
///
/// Employer actions are hybrid, like QoreChain's own transactions: they must be
/// sent by the employer's account (secp256k1) AND carry the employer's
/// ML-DSA-87 signature, so they stay safe while either algorithm holds.
///
/// ML-DSA-87 signatures are verified on chain by QoreChain's `pqcVerify`
/// precompile against the key the signer registered on chain (`pqcKeyStatus`
/// precompile). No post-quantum public key is stored here, so a key rotated on
/// chain is picked up automatically.
///
/// Earned wages are ring-fenced: the employer can only ever withdraw the FREE
/// balance (treasury minus salaries already earned), even with the PQ key.
///
/// The signed text is human readable and is wrapped in QoreSign's message
/// domain, `"qorechain-msg-v1|" + cosmosChainId + "|" + text`, so the QoreX
/// wallet's `signArbitrary` and the CLI produce the very same ML-DSA-87
/// signature over the very same bytes.
contract LatticePayroll is ReentrancyGuard {
    using SafeERC20 for IERC20;
    using Strings for uint256;
    using Strings for address;

    // ---------------------------------------------------------------- constants

    IQorePqc internal constant PQC_VERIFY = IQorePqc(0x0000000000000000000000000000000000000a01);
    IQorePqc internal constant PQC_KEYS = IQorePqc(0x0000000000000000000000000000000000000a02);

    /// @notice Algorithm id of ML-DSA-87 in the chain's PQC key registry.
    uint8 public constant ML_DSA_87 = 1;
    /// @notice QoreSign message domain; the ML-DSA-87 key signs `PQ_DOMAIN + chainId + "|" + text`.
    string public constant PQ_DOMAIN = "qorechain-msg-v1|";
    /// @notice A "month" for salary streaming purposes.
    uint256 public constant MONTH = 30 days;
    /// @notice A signed authorisation may not be valid for longer than this.
    uint256 public constant MAX_SIGNATURE_TTL = 1 days;

    uint256 internal constant WAD = 1e18;

    // -------------------------------------------------------------------- state

    /// @notice The stablecoin salaries are paid in (fUSD on the QoreChain testnet).
    IERC20 public immutable token;
    uint8 public immutable tokenDecimals;
    /// @notice The employer: operator account AND the account whose registered
    ///         ML-DSA-87 key authorises every sensitive change.
    address public immutable employer;
    /// @notice Cosmos chain id the PQ signatures are bound to, e.g. "qorechain-diana".
    string public cosmosChainId;
    string public tokenSymbol;

    struct Employee {
        bool known; // ever added (kept in the list)
        bool active; // currently streaming
        address payout; // where claims are paid
        uint64 lastAccrual; // last time accruedWad was brought up to date
        uint256 monthlySalary; // token base units per MONTH
        uint256 ratePerSecondWad; // monthlySalary * 1e18 / MONTH
        uint256 accruedWad; // earned and not yet claimed, scaled by 1e18
    }

    mapping(address => Employee) internal _employees;
    /// @dev Only for off-chain enumeration (employeeCount / employeeAt). No function
    ///      loops over it, so its length can never make a call run out of gas, and it
    ///      only grows through an employer-signed addEmployee (a returning employee is
    ///      not pushed twice).
    address[] internal _employeeList;

    /// @notice Per-signer counter included in every signed message: a signature works once.
    mapping(address => uint256) public pqNonce;

    /// @notice Sum of every active employee's ratePerSecondWad.
    uint256 public totalRateWad;
    uint256 internal _liabilitiesWad; // all earned, unclaimed salary at _liabilitiesUpdatedAt
    uint64 internal _liabilitiesUpdatedAt;

    /// @notice Most the employer's classical key alone can withdraw per UTC day.
    uint256 public dailyLimit;
    uint256 public spentToday;
    uint64 public spendDay;
    /// @notice When true, classical-key withdrawals are frozen until a PQ-signed unlock.
    bool public locked;

    // ------------------------------------------------------------------- events

    event Funded(address indexed from, uint256 amount);
    event EmployeeAdded(address indexed employee, address payout, uint256 monthlySalary);
    event SalaryChanged(address indexed employee, uint256 oldMonthlySalary, uint256 newMonthlySalary);
    event EmployeeRemoved(address indexed employee, uint256 stillOwed);
    event PayoutChanged(address indexed employee, address oldPayout, address newPayout);
    event SalaryClaimed(address indexed employee, address indexed payout, uint256 amount);
    event LimitedWithdrawal(address indexed to, uint256 amount, uint256 spentToday);
    event TreasuryWithdrawal(address indexed to, uint256 amount);
    event DailyLimitChanged(uint256 oldLimit, uint256 newLimit);
    event LockdownChanged(bool locked);
    event PqAuthorized(address indexed signer, uint256 nonce, bytes32 messageHash);

    // ------------------------------------------------------------------- errors

    error NotEmployer();
    error ZeroAddress();
    error ZeroAmount();
    error AlreadyActive(address employee);
    error NotActive(address employee);
    error UnknownEmployee(address employee);
    error NothingToClaim();
    error Locked();
    error DailyLimitExceeded(uint256 remainingToday);
    error InsufficientFreeBalance(uint256 freeBalance);
    error SignatureExpired(uint256 deadline);
    error DeadlineTooFar(uint256 deadline);
    error PqKeyNotRegistered(address signer);
    error PqKeyNotProven(address signer);
    error UnsupportedPqAlgorithm(uint8 algorithmId);
    error BadPqSignature();

    modifier onlyEmployer() {
        if (msg.sender != employer) revert NotEmployer();
        _;
    }

    constructor(IERC20 token_, address employer_, string memory cosmosChainId_, uint256 dailyLimit_) {
        if (address(token_) == address(0) || employer_ == address(0)) revert ZeroAddress();
        token = token_;
        employer = employer_;
        cosmosChainId = cosmosChainId_;
        dailyLimit = dailyLimit_;
        _liabilitiesUpdatedAt = uint64(block.timestamp);

        uint8 decimals_ = 18;
        string memory symbol_ = "TOKEN";
        try IERC20Metadata(address(token_)).decimals() returns (uint8 d) {
            decimals_ = d;
        } catch {}
        try IERC20Metadata(address(token_)).symbol() returns (string memory s) {
            symbol_ = s;
        } catch {}
        tokenDecimals = decimals_;
        tokenSymbol = symbol_;
    }

    // ===================================================== anyone: fund & claim

    /// @notice Move `amount` of the stablecoin from the caller into the payroll (approve first).
    function fund(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Funded(msg.sender, token.balanceOf(address(this)) - before);
    }

    /// @notice Pay `employee` everything they have earned so far, to their payout address.
    /// @dev Anyone may call it: the money can only go to the payout address the employee
    ///      chose with their own ML-DSA-87 key. If the treasury runs short it pays what it
    ///      can and the rest stays owed. Front-running a claim gains the caller nothing: the
    ///      amount and the recipient are fixed by the contract, not by the caller.
    function claim(address employee) external nonReentrant returns (uint256 paid) {
        Employee storage e = _employees[employee];
        if (!e.known) revert UnknownEmployee(employee);
        _accrueGlobal();
        _accrue(e);

        uint256 owedNow = e.accruedWad / WAD;
        uint256 balance = token.balanceOf(address(this));
        paid = owedNow < balance ? owedNow : balance;
        if (paid == 0) revert NothingToClaim();

        e.accruedWad -= paid * WAD;
        _liabilitiesWad -= paid * WAD;
        address payout = e.payout;
        emit SalaryClaimed(employee, payout, paid);
        token.safeTransfer(payout, paid);
    }

    // ============================================ employer, classical key only

    /// @notice Day-to-day withdrawal with the classical key, capped per UTC day and
    ///         limited to the free balance. This is the most a stolen (or
    ///         quantum-recovered) secp256k1 key can ever take.
    function withdrawWithinLimit(address to, uint256 amount) external onlyEmployer nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (locked) revert Locked();
        _rollDay();
        uint256 remaining = dailyLimit > spentToday ? dailyLimit - spentToday : 0;
        if (amount > remaining) revert DailyLimitExceeded(remaining);
        _accrueGlobal();
        uint256 free = _freeBalance();
        if (amount > free) revert InsufficientFreeBalance(free);

        spentToday += amount;
        emit LimitedWithdrawal(to, amount, spentToday);
        token.safeTransfer(to, amount);
    }

    /// @notice Freeze classical-key withdrawals. Making the payroll safer needs no PQ key;
    ///         an attacker gains nothing by calling it.
    function lockdown() external onlyEmployer {
        if (!locked) {
            locked = true;
            emit LockdownChanged(true);
        }
    }

    // ============================ employer, hybrid: account AND ML-DSA-87 signature

    function addEmployee(
        address employee,
        address payout,
        uint256 monthlySalary,
        uint256 deadline,
        bytes calldata pqSignature
    ) external onlyEmployer nonReentrant {
        if (employee == address(0) || payout == address(0)) revert ZeroAddress();
        if (monthlySalary == 0) revert ZeroAmount();
        Employee storage e = _employees[employee];
        if (e.active) revert AlreadyActive(employee);
        _authorize(employer, deadline, addEmployeeMessage(employee, payout, monthlySalary, deadline), pqSignature);

        _accrueGlobal();
        if (!e.known) {
            e.known = true;
            _employeeList.push(employee);
        }
        _accrue(e); // a returning employee keeps what they were still owed
        uint256 rate = (monthlySalary * WAD) / MONTH;
        e.active = true;
        e.payout = payout;
        e.monthlySalary = monthlySalary;
        e.ratePerSecondWad = rate;
        totalRateWad += rate;
        emit EmployeeAdded(employee, payout, monthlySalary);
    }

    function setSalary(address employee, uint256 monthlySalary, uint256 deadline, bytes calldata pqSignature)
        external
        onlyEmployer
        nonReentrant
    {
        if (monthlySalary == 0) revert ZeroAmount();
        Employee storage e = _employees[employee];
        if (!e.active) revert NotActive(employee);
        _authorize(employer, deadline, setSalaryMessage(employee, monthlySalary, deadline), pqSignature);

        _accrueGlobal();
        _accrue(e);
        uint256 rate = (monthlySalary * WAD) / MONTH;
        totalRateWad = totalRateWad - e.ratePerSecondWad + rate;
        emit SalaryChanged(employee, e.monthlySalary, monthlySalary);
        e.monthlySalary = monthlySalary;
        e.ratePerSecondWad = rate;
    }

    /// @notice Stop an employee's stream. What they already earned stays claimable.
    function removeEmployee(address employee, uint256 deadline, bytes calldata pqSignature)
        external
        onlyEmployer
        nonReentrant
    {
        Employee storage e = _employees[employee];
        if (!e.active) revert NotActive(employee);
        _authorize(employer, deadline, removeEmployeeMessage(employee, deadline), pqSignature);

        _accrueGlobal();
        _accrue(e);
        totalRateWad -= e.ratePerSecondWad;
        e.ratePerSecondWad = 0;
        e.monthlySalary = 0;
        e.active = false;
        emit EmployeeRemoved(employee, e.accruedWad / WAD);
    }

    /// @notice Withdraw any amount of the FREE treasury (never employees' earned wages).
    function treasuryWithdraw(address to, uint256 amount, uint256 deadline, bytes calldata pqSignature)
        external
        onlyEmployer
        nonReentrant
    {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        _authorize(employer, deadline, treasuryWithdrawMessage(to, amount, deadline), pqSignature);

        _accrueGlobal();
        uint256 free = _freeBalance();
        if (amount > free) revert InsufficientFreeBalance(free);
        emit TreasuryWithdrawal(to, amount);
        token.safeTransfer(to, amount);
    }

    function setDailyLimit(uint256 newLimit, uint256 deadline, bytes calldata pqSignature) external onlyEmployer {
        _authorize(employer, deadline, setDailyLimitMessage(newLimit, deadline), pqSignature);
        emit DailyLimitChanged(dailyLimit, newLimit);
        dailyLimit = newLimit;
    }

    function unlock(uint256 deadline, bytes calldata pqSignature) external onlyEmployer {
        _authorize(employer, deadline, unlockMessage(deadline), pqSignature);
        if (locked) {
            locked = false;
            emit LockdownChanged(false);
        }
    }

    // ========================================= employee, ML-DSA-87 signed action

    /// @notice Change where `employee` is paid. Needs the EMPLOYEE's own ML-DSA-87
    ///         signature: neither the employer nor a thief with the employee's
    ///         classical key can divert a salary (the classic "payroll diversion" fraud).
    /// @dev Any account may submit it (usually the employer relays it), so the employee
    ///      needs no gas or EVM window. The signature binds the employee, the new payout,
    ///      this contract, the chain, a nonce and a deadline.
    function changePayout(address employee, address newPayout, uint256 deadline, bytes calldata pqSignature)
        external
        nonReentrant
    {
        if (newPayout == address(0)) revert ZeroAddress();
        Employee storage e = _employees[employee];
        if (!e.known) revert UnknownEmployee(employee);
        _authorize(employee, deadline, changePayoutMessage(employee, newPayout, deadline), pqSignature);

        emit PayoutChanged(employee, e.payout, newPayout);
        e.payout = newPayout;
    }

    // ======================================================== messages to sign
    //
    // Each returns the exact human-readable text the signer approves. The bytes
    // ML-DSA-87 actually signs are `pqSignBytes(text)`.

    function addEmployeeMessage(address employee, address payout, uint256 monthlySalary, uint256 deadline)
        public
        view
        returns (string memory)
    {
        return string.concat(
            _header("Add employee", employer, deadline),
            "Employee: ", employee.toChecksumHexString(), "\n",
            "Payout address: ", payout.toChecksumHexString(), "\n",
            "Monthly salary: ", formatAmount(monthlySalary)
        );
    }

    function setSalaryMessage(address employee, uint256 monthlySalary, uint256 deadline)
        public
        view
        returns (string memory)
    {
        return string.concat(
            _header("Change salary", employer, deadline),
            "Employee: ", employee.toChecksumHexString(), "\n",
            "New monthly salary: ", formatAmount(monthlySalary)
        );
    }

    function removeEmployeeMessage(address employee, uint256 deadline) public view returns (string memory) {
        return string.concat(
            _header("Remove employee", employer, deadline), "Employee: ", employee.toChecksumHexString()
        );
    }

    function treasuryWithdrawMessage(address to, uint256 amount, uint256 deadline)
        public
        view
        returns (string memory)
    {
        return string.concat(
            _header("Treasury withdrawal", employer, deadline),
            "To: ", to.toChecksumHexString(), "\n",
            "Amount: ", formatAmount(amount)
        );
    }

    function setDailyLimitMessage(uint256 newLimit, uint256 deadline) public view returns (string memory) {
        return string.concat(_header("Change daily limit", employer, deadline), "New daily limit: ", formatAmount(newLimit));
    }

    function unlockMessage(uint256 deadline) public view returns (string memory) {
        return string.concat(_header("Lift lockdown", employer, deadline), "Classical-key withdrawals resume.");
    }

    function changePayoutMessage(address employee, address newPayout, uint256 deadline)
        public
        view
        returns (string memory)
    {
        return string.concat(
            _header("Change payout address", employee, deadline),
            "Employee: ", employee.toChecksumHexString(), "\n",
            "New payout address: ", newPayout.toChecksumHexString()
        );
    }

    /// @notice The exact bytes the ML-DSA-87 key signs for `text` (QoreSign message domain).
    function pqSignBytes(string memory text) public view returns (bytes memory) {
        return abi.encodePacked(PQ_DOMAIN, cosmosChainId, "|", text);
    }

    /// @notice `amount` in token units with every decimal, e.g. "1500.000000 fUSD".
    function formatAmount(uint256 amount) public view returns (string memory) {
        uint8 d = tokenDecimals;
        if (d == 0) return string.concat(amount.toString(), " ", tokenSymbol);
        uint256 unit = 10 ** d;
        string memory frac = (amount % unit).toString();
        while (bytes(frac).length < d) frac = string.concat("0", frac);
        return string.concat((amount / unit).toString(), ".", frac, " ", tokenSymbol);
    }

    // =================================================================== views

    function employeeCount() external view returns (uint256) {
        return _employeeList.length;
    }

    function employeeAt(uint256 index) external view returns (address) {
        return _employeeList[index];
    }

    /// @notice Everything the dashboard needs about one employee.
    function getEmployee(address employee)
        external
        view
        returns (
            bool known,
            bool active,
            address payout,
            uint256 monthlySalary,
            uint256 ratePerSecondWad,
            uint256 owed
        )
    {
        Employee storage e = _employees[employee];
        return (e.known, e.active, e.payout, e.monthlySalary, e.ratePerSecondWad, owedTo(employee));
    }

    /// @notice Salary `employee` has earned and not claimed yet, in token base units.
    function owedTo(address employee) public view returns (uint256) {
        Employee storage e = _employees[employee];
        return (e.accruedWad + e.ratePerSecondWad * (block.timestamp - e.lastAccrual)) / WAD;
    }

    /// @notice All earned, unclaimed salary (rounded up), in token base units.
    function totalLiabilities() public view returns (uint256) {
        return Math.ceilDiv(_liabilitiesNowWad(), WAD);
    }

    /// @notice Treasury the employer may still withdraw: balance minus earned wages.
    function freeBalance() external view returns (uint256) {
        uint256 balance = token.balanceOf(address(this));
        uint256 liabilities = totalLiabilities();
        return balance > liabilities ? balance - liabilities : 0;
    }

    /// @notice Seconds until the treasury can no longer cover salaries as they stream.
    function runwaySeconds() external view returns (uint256) {
        if (totalRateWad == 0) return type(uint256).max;
        uint256 balanceWad = token.balanceOf(address(this)) * WAD;
        uint256 liabilitiesWad = _liabilitiesNowWad();
        return balanceWad > liabilitiesWad ? (balanceWad - liabilitiesWad) / totalRateWad : 0;
    }

    /// @notice What the classical key may still withdraw today.
    function remainingDailyAllowance() external view returns (uint256) {
        uint256 spent = uint64(block.timestamp / 1 days) == spendDay ? spentToday : 0;
        return dailyLimit > spent ? dailyLimit - spent : 0;
    }

    // ================================================================ internals

    /// @dev Check the deadline, verify `signer`'s ML-DSA-87 signature over `text`
    ///      with the chain's precompiles, and consume the signer's nonce.
    function _authorize(address signer, uint256 deadline, string memory text, bytes calldata pqSignature) internal {
        if (block.timestamp > deadline) revert SignatureExpired(deadline);
        if (deadline > block.timestamp + MAX_SIGNATURE_TTL) revert DeadlineTooFar(deadline);

        (bool registered, uint8 algorithmId, bytes memory pubkey, bool proven) = PQC_KEYS.pqcKeyStatus(signer);
        if (!registered || pubkey.length == 0) revert PqKeyNotRegistered(signer);
        if (algorithmId != ML_DSA_87) revert UnsupportedPqAlgorithm(algorithmId);
        if (!proven) revert PqKeyNotProven(signer);

        bytes memory signed = pqSignBytes(text);
        if (!PQC_VERIFY.pqcVerify(pubkey, pqSignature, signed)) revert BadPqSignature();

        uint256 n = pqNonce[signer];
        pqNonce[signer] = n + 1;
        emit PqAuthorized(signer, n, keccak256(signed));
    }

    function _header(string memory action, address signer, uint256 deadline) internal view returns (string memory) {
        string memory top = string.concat(
            "LatticePay authorization\n",
            "Action: ", action, "\n",
            "Payroll: ", address(this).toChecksumHexString(), "\n"
        );
        return string.concat(
            top,
            "Network: ", cosmosChainId, " (EVM ", block.chainid.toString(), ")\n",
            "Signer: ", signer.toChecksumHexString(), "\n",
            "Nonce: ", pqNonce[signer].toString(), "\n",
            "Valid until: ", deadline.toString(), " (unix time)\n"
        );
    }

    function _accrueGlobal() internal {
        uint256 elapsed = block.timestamp - _liabilitiesUpdatedAt;
        if (elapsed > 0) {
            _liabilitiesWad += totalRateWad * elapsed;
            _liabilitiesUpdatedAt = uint64(block.timestamp);
        }
    }

    function _accrue(Employee storage e) internal {
        uint256 elapsed = block.timestamp - e.lastAccrual;
        if (elapsed > 0) {
            e.accruedWad += e.ratePerSecondWad * elapsed;
        }
        e.lastAccrual = uint64(block.timestamp);
    }

    function _liabilitiesNowWad() internal view returns (uint256) {
        return _liabilitiesWad + totalRateWad * (block.timestamp - _liabilitiesUpdatedAt);
    }

    /// @dev Call after _accrueGlobal().
    function _freeBalance() internal view returns (uint256) {
        uint256 balance = token.balanceOf(address(this));
        // Rounded UP so wages are never under-protected (OpenZeppelin's audited ceilDiv; WAD is never 0).
        uint256 liabilities = Math.ceilDiv(_liabilitiesWad, WAD);
        return balance > liabilities ? balance - liabilities : 0;
    }

    function _rollDay() internal {
        uint64 today = uint64(block.timestamp / 1 days);
        if (today != spendDay) {
            spendDay = today;
            spentToday = 0;
        }
    }
}
