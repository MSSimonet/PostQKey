import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'public/sw.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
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
