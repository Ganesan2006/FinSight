const fs = require("fs");
const path = require("path");
const { IOSConfig, withInfoPlist, withXcodeProject } = require("@expo/config-plugins");

const IOS_BRIDGE_FILES = [
  "SmsShortcutsStorage.swift",
  "LogTransactionSmsIntent.swift",
  "IosSmsBridge.swift",
  "IosSmsBridge.m",
];

function withIosSmsBridge(config) {
  config = withInfoPlist(config, (cfg) => {
    if (!cfg.modResults.NSUserNotificationsUsageDescription) {
      cfg.modResults.NSUserNotificationsUsageDescription =
        "Notify you when payment SMS alerts sent via Apple Shortcuts are ready for review.";
    }
    return cfg;
  });

  config = withXcodeProject(config, (cfg) => {
    const projectRoot = cfg.modRequest.projectRoot;
    const platformRoot = cfg.modRequest.platformProjectRoot;
    const appName = IOSConfig.XcodeUtils.getProjectName(projectRoot);
    const destDir = path.join(platformRoot, appName, "IosSmsBridge");
    fs.mkdirSync(destDir, { recursive: true });

    const sourceDir = path.join(projectRoot, "plugins", "ios");
    const target = IOSConfig.XcodeUtils.getApplicationNativeTarget({ project: cfg.modResults });

    for (const fileName of IOS_BRIDGE_FILES) {
      fs.copyFileSync(path.join(sourceDir, fileName), path.join(destDir, fileName));
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath: path.join(appName, "IosSmsBridge", fileName),
        groupName: appName,
        project: cfg.modResults,
        targetUuid: target.uuid,
      });
    }

    // Ensure bridging header imports React/RCTBridgeModule.h and deployment target >= 16.0 for AppIntents.
    const bridgingPath = path.join(platformRoot, appName, `${appName}-Bridging-Header.h`);
    const importLine = "#import <React/RCTBridgeModule.h>";
    const existingHeader = fs.existsSync(bridgingPath) ? fs.readFileSync(bridgingPath, "utf8") : "";
    if (!existingHeader.includes(importLine)) {
      fs.writeFileSync(bridgingPath, `${existingHeader}${existingHeader ? "\n" : ""}${importLine}\n`);
    }

    const configs = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(cfg.modResults, target.pbxNativeTarget.buildConfigurationList);
    for (const [, buildConfig] of configs) {
      const settings = buildConfig.buildSettings || {};
      const currentTarget = parseFloat(String(settings.IPHONEOS_DEPLOYMENT_TARGET || "0").replace(/"/g, ""));
      if (!Number.isFinite(currentTarget) || currentTarget < 16.0) {
        settings.IPHONEOS_DEPLOYMENT_TARGET = "16.0";
      }
      if (!settings.SWIFT_OBJC_BRIDGING_HEADER) {
        settings.SWIFT_OBJC_BRIDGING_HEADER = `"${appName}/${appName}-Bridging-Header.h"`;
      }
      buildConfig.buildSettings = settings;
    }

    return cfg;
  });

  return config;
}

module.exports = withIosSmsBridge;
