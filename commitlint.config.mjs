export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [
      2,
      "always",
      ["feat", "fix", "docs", "test", "refactor", "perf", "build", "ci", "chore", "revert"],
    ],
    "scope-enum": [
      2,
      "always",
      [
        "protocol",
        "sim",
        "game",
        "server",
        "web",
        "e2e",
        "security",
        "ci",
        "docs",
        "adr",
        "build",
        "release",
        "deps",
      ],
    ],
    "scope-case": [2, "always", "lower-case"],
    "header-max-length": [2, "always", 72],
    "subject-empty": [2, "never"],
    "type-empty": [2, "never"],
  },
};
