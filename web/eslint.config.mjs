import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    // Rules new in the React Compiler era of eslint-plugin-react-hooks; the existing effects were written before them.
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/immutability": "off",
    },
  },
  {
    // next/link prefetches every link in view, and each prefetch runs the Cloudflare Worker (free plan: 100,000 a
    // day, exceeded 2026-12-11). components/Link.tsx prefetches on hover, touch or focus instead.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/Link.tsx"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "next/link", message: "Use @/components/Link: it prefetches on hover, not on view (Worker request quota)." }] }],
    },
  },
  {
    // Type shapes for the plain-script pages: their globals are declared with `declare var`, as the page scripts use them.
    files: ["typecheck/**/*.d.ts"],
    rules: { "no-var": "off", "@next/next/no-assign-module-variable": "off" },
  },
  {
    ignores: ["node_modules/**", ".next/**", ".open-next/**", "public/**", ".wrangler/**", "cloudflare-env.d.ts", "out/**", "build/**", "next-env.d.ts"],
  },
];

export default eslintConfig;
