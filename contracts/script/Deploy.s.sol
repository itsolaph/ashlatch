// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ashlatch} from "../src/Ashlatch.sol";

interface Vm {
    function envBytes32(string calldata) external returns (bytes32);
    function envOr(string calldata, address) external returns (address);
    function startBroadcast() external;
    function stopBroadcast() external;
}

contract DeployAshlatch {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    // Official X Layer Mainnet (chain ID 196) addresses
    address public constant XLAYER_NPM = 0x315e413A11AB0df498eF83873012430ca36638Ae;
    address public constant XLAYER_EOA_POLICY = 0x97cfA1F04861fEC1d3093Caae908261Fbe4e61Ae;
    address public constant XLAYER_PQSBT = 0xb6cFCEf7BFA347e9976d2a22Eec6b8E48002Db04;

    function run() external returns (Ashlatch deployed) {
        require(block.chainid == 196, "XLAYER_MAINNET_196_ONLY");

        address npm = vm.envOr("POSITION_MANAGER", XLAYER_NPM);
        address eoaPolicy = vm.envOr("EOA_POLICY", XLAYER_EOA_POLICY);
        address pqsbt = vm.envOr("PQSBT", XLAYER_PQSBT);
        bytes32 treasurySlhPk = vm.envBytes32("TREASURY_SLH_PK");

        require(npm.code.length > 0, "NPM_NO_CODE");
        require(treasurySlhPk != bytes32(0), "TREASURY_SLH_PK_ZERO");

        vm.startBroadcast();
        deployed = new Ashlatch(npm, eoaPolicy, pqsbt, treasurySlhPk);
        vm.stopBroadcast();
    }
}
