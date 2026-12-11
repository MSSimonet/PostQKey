import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'dist-extension', 'coverage', 'public/sw.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['test/e2e/**/*.mjs', '*.config.{js,ts}'], languageOptions: { globals: globals.node } },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-globals': ['error', { name: 'Math.random', message: 'Usar crypto.getRandomValues' }],
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Usar crypto.getRandomValues para cualquier cosa aleatoria.' }],
    },
  },
);
