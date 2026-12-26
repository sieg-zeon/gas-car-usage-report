/**
 * Copyright 2023 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *       http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { defineConfig } from 'vite-plus';

export default defineConfig({
  // `vp run <タスク名>` で実行する。結果は既定でキャッシュされ、入力が変わらなければ再実行されない
  run: {
    tasks: {
      // 整形、lint、型チェックをまとめて行う
      'check': 'vp check',
      // ライセンス表記を付け、整形と lint の違反を自動修正する
      'check:fix': {
        command: ['vp run license', 'vp check --fix'],
        cache: false,
      },
      // 各ファイルの先頭にライセンス表記を付ける
      'license': {
        command: 'license-check-and-add add -f license-config.json',
        cache: false,
      },
      'test': {
        command: 'jest test/ --passWithNoTests --detectOpenHandles',
        cache: false,
      },

      // GAS に反映するファイルを dist/ に作る
      'build': {
        command: [
          'rimraf build dist',
          'rollup --no-treeshake -c rollup.config.mjs',
          'ncp appsscript.json dist/appsscript.json',
        ],
        cache: false,
      },

      // 開発環境に反映する。.env の DEV_DEPLOYMENT_ID を使う（初回は未設定でよい）
      'deploy': {
        command:
          'vp run check:fix && vp run test && vp run build && ncp .clasp-dev.json .clasp.json && clasp push -f && . ./.env && clasp deploy $DEV_DEPLOYMENT_ID',
        cache: false,
      },
      // 本番環境に反映する。.env の PROD_DEPLOYMENT_ID を使う（初回は未設定でよい）
      'deploy:prod': {
        command:
          'vp run check:fix && vp run test && vp run build && ncp .clasp-prod.json .clasp.json && clasp push && . ./.env && clasp deploy $PROD_DEPLOYMENT_ID',
        cache: false,
      },
    },
  },
  lint: {
    options: { typeAware: true, typeCheck: true },
    plugins: ['oxc', 'typescript', 'unicorn'],
    categories: { correctness: 'error' },
    ignorePatterns: ['build/**', 'dist/**'],
    // correctness に含まれないが、gts（Google TypeScript Style）で有効だったルール
    rules: {
      'block-scoped-var': 'error',
      'eqeqeq': 'error',
      'no-array-constructor': 'error',
      'no-case-declarations': 'error',
      'no-empty': 'error',
      'no-fallthrough': 'error',
      'no-prototype-builtins': 'error',
      'no-regex-spaces': 'error',
      'no-unexpected-multiline': 'error',
      'no-unused-vars': ['error', { caughtErrors: 'none' }],
      'no-var': 'error',
      'prefer-arrow-callback': 'error',
      'prefer-const': 'error',
      'prefer-rest-params': 'error',
      'prefer-spread': 'error',
      'typescript/ban-ts-comment': 'warn',
      'typescript/no-explicit-any': 'warn',
      'typescript/no-namespace': 'error',
      'typescript/no-unnecessary-type-constraint': 'error',
      'no-restricted-properties': [
        'error',
        { object: 'describe', property: 'only' },
        { object: 'it', property: 'only' },
      ],
    },
  },
  fmt: {
    printWidth: 80,
    singleQuote: true,
    trailingComma: 'es5',
    arrowParens: 'avoid',
    quoteProps: 'consistent',
    sortPackageJson: false,
    ignorePatterns: ['build', 'dist', 'package-lock.json', 'pnpm-lock.yaml'],
  },
});
