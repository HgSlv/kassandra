import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const layerImports = (layer, forbiddenRegex, allowed) => ({
  files: [`src/${layer}/**/*.ts`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [{ regex: forbiddenRegex, message: `The ${layer} layer may only import ${allowed}.` }]
      }
    ]
  }
});

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'test/fixtures/', 'bin/'] },
  {
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' }
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: { project: './tsconfig.eslint.json', tsconfigRootDir: import.meta.dirname }
    },
    rules: {
      'no-warning-comments': ['error', { terms: ['todo', 'fixme', 'hack', 'xxx', 'stopship'], location: 'anywhere' }],
      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          allowForKnownSafeCalls: [
            { from: 'package', package: 'node:test', name: ['describe', 'it', 'test', 'suite', 'before', 'after'] }
          ]
        }
      ]
    }
  },
  { files: ['src/interface/**/*.ts', 'scripts/**', 'test/**/*.ts'], rules: { 'no-console': 'off' } },
  {
    // People can only hold so much in mind at a time; tests are exempt because their describe blocks are long by nature.
    files: ['src/**/*.ts', 'scripts/**/*.js'],
    rules: {
      'max-lines': ['error', 300],
      'max-lines-per-function': ['error', 50],
      complexity: ['error', 10]
    }
  },
  { files: ['**/*.js', '**/*.mjs'], ...tseslint.configs.disableTypeChecked },
  {
    files: ['**/*.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  },
  layerImports('domain', '^(?!\\.)|(^|/)(ports|application|infrastructure|interface)(/|$)', 'other domain files'),
  layerImports('ports', '^(?!\\.)|(^|/)(application|infrastructure|interface)(/|$)', 'domain and other ports'),
  layerImports('application', '^(\\.\\./)+(infrastructure|interface)(/|$)', 'ports, domain and packages'),
  layerImports('infrastructure', '^(\\.\\./)+(application|interface)(/|$)', 'ports, domain and packages'),
  prettier
);
