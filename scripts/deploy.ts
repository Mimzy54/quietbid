import { ethers, network } from "hardhat";

/**
 * Deploy QuietBid. DO NOT RUN without Diana's approval, a funded BSC testnet
 * wallet she controls, and the key supplied via secure entry / environment.
 * This build only prepared the script; nothing was deployed.
 *
 * Expected network: bscTestnet (chain 97). QuietBid inherits
 * ZamaMultiChainConfig, so the coprocessor config for chain 97 is selected
 * automatically at construction.
 */
async function main() {
  if (network.name !== "bscTestnet") {
    throw new Error(`Refusing to deploy on "${network.name}". Use --network bscTestnet (chain 97).`);
  }
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No deployer account. Supply DEPLOYER_PRIVATE_KEY via secure entry.");
  console.log("Deployer:", deployer.address);
  console.log("Chain ID:", (await ethers.provider.getNetwork()).chainId.toString());

  const factory = await ethers.getContractFactory("QuietBid");
  const quietBid = await factory.deploy();
  await quietBid.waitForDeployment();
  const address = await quietBid.getAddress();
  console.log("QuietBid deployed:", address);
  console.log("Explorer:", `https://testnet.bscscan.com/address/${address}`);
  console.log("confidentialProtocolId:", (await quietBid.confidentialProtocolId()).toString());
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
