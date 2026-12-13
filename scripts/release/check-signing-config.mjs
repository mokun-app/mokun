const requiredWhenEnabled = [
  {
    enabledVar: "MOKUN_ENABLE_MACOS_SIGNING",
    requiredVars: ["MOKUN_MACOS_SIGN_IDENTITY", "MOKUN_MACOS_NOTARY_PROFILE"]
  },
  {
    enabledVar: "MOKUN_ENABLE_WINDOWS_SIGNING",
    requiredVars: ["MOKUN_WINDOWS_SIGN_CERT_THUMBPRINT"]
  }
];

const errors = [];
for (const check of requiredWhenEnabled) {
  const enabled = process.env[check.enabledVar] === "true";
  if (!enabled) {
    continue;
  }

  for (const requiredVar of check.requiredVars) {
    if (!process.env[requiredVar] || process.env[requiredVar]?.trim().length === 0) {
      errors.push(`${requiredVar} is required when ${check.enabledVar}=true`);
    }
  }
}

if (errors.length > 0) {
  console.error("Signing configuration check failed:");
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exitCode = 1;
} else {
  console.log("Signing configuration check passed.");
}
