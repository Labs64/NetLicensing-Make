import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
    // `const { send, ...rest }` is how a key is left out.
    rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] }
  }
];
