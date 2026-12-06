// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
	expoConfig,
	{
		ignores: ["dist/*"],
		rules: {
			// Disable React hooks exhaustive deps warning
			"react-hooks/exhaustive-deps": "off",
			// Disable unused variables warning
			"@typescript-eslint/no-unused-vars": "off",
			// TypeScript already checks the members of a namespace import; this rule misreads the build
			// of some Expo modules (an export after a comment on the same line) and reports them missing
			"import/namespace": "off",
		},
	},
]);
