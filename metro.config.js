const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
config.resolver.resolveRequest = (context, name, platform) => {
  if (platform === "web" && name === "expo-sqlite")
    return {
      type: "sourceFile",
      filePath: require.resolve("./preview/sqlite.js"),
    };
  if (platform === "web" && name === "expo-local-authentication")
    return {
      type: "sourceFile",
      filePath: require.resolve("./preview/auth.js"),
    };
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
