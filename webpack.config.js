var webpack = require('webpack'),
  path = require('path'),
  fileSystem = require('fs-extra'),
  env = require('./serve/env'),
  CopyWebpackPlugin = require('copy-webpack-plugin'),
  HtmlWebpackPlugin = require('html-webpack-plugin'),
  TerserPlugin = require('terser-webpack-plugin');
var { CleanWebpackPlugin } = require('clean-webpack-plugin');

const ASSET_PATH = process.env.ASSET_PATH || '/';
/** 构建单个入口 */
const entry = process.env.ENTRY || '';

var alias = {
  'onnxruntime-web$': path.resolve(__dirname, 'node_modules/onnxruntime-web/dist/ort.wasm.min.mjs'),
  'react-dom': '@hot-loader/react-dom',
  '@': path.resolve('./src'),
  'react/jsx-runtime': 'react/jsx-runtime.js'
};

// load the secrets
var secretsPath = path.join(__dirname, 'secrets.' + env.NODE_ENV + '.js');

var fileExtensions = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'eot',
  'otf',
  'svg',
  'ttf',
  'woff',
  'woff2',
];

if (fileSystem.existsSync(secretsPath)) {
  alias['secrets'] = secretsPath;
}

const ALL_ENTRY = {
  // newtab: path.join(__dirname, 'src', 'pages', 'Newtab', 'index.tsx'),
  // options: path.join(__dirname, 'src', 'pages', 'Options', 'index.tsx'),
  popup: path.join(__dirname, 'src', 'pages', 'Popup', 'bootstrap.ts'),
  background: path.join(__dirname, 'src', 'pages', 'Background', 'index.ts'),
  contentScript: path.join(__dirname, 'src', 'pages', 'ContentScript', 'index.ts'),
  pageIndexContent: path.join(__dirname, 'src', 'pages', 'ContentScript', 'pageIndex.ts'),
  quickSearch: path.join(__dirname, 'src', 'pages', 'QuickSearch', 'index.tsx'),
  glassRuntime: path.join(__dirname, 'src', 'pages', 'ContentScript', 'glassRuntime.ts'),
  semanticOffscreen: path.join(__dirname, 'src', 'pages', 'Semantic', 'offscreen.ts'),
  semanticWorker: { import: path.join(__dirname, 'src', 'pages', 'Semantic', 'worker.ts'), chunkLoading: 'import-scripts' },
  // contentScript: path.join(__dirname, 'src', 'pages', 'Content', 'index.ts'),
  // devtools: path.join(__dirname, 'src', 'pages', 'Devtools', 'index.ts'),
  // panel: path.join(__dirname, 'src', 'pages', 'Panel', 'index.tsx'),
}

var options = {
  mode: process.env.NODE_ENV || 'development',
  entry: entry ? { [entry]: ALL_ENTRY[entry] } : ALL_ENTRY,
  chromeExtensionBoilerplate: {
    notHotReload: ['background', 'contentScript', 'pageIndexContent', 'devtools', 'semanticWorker', 'semanticOffscreen'],
  },
  output: {
    filename: '[name].bundle.js',
    path: path.resolve(__dirname, 'build'),
    clean: true,
    publicPath: ASSET_PATH,
    globalObject: 'globalThis',
  },
  experiments: { asyncWebAssembly: true },
  module: {
    rules: [
      { test: /\.css$/, resourceQuery: /raw/, type: 'asset/source' },
      {
        // look for .css or .scss files
        test: /\.(css|less)$/,
        resourceQuery: { not: [/raw/] },
        // in the `src` directory
        use: [
          {
            loader: 'style-loader',
          },
          {
            loader: 'css-loader',
          },
          {
            loader: 'less-loader',
            options: {
              sourceMap: true,
              lessOptions: {
                javascriptEnabled: true,
              }
            },
          },
        ],
      },
      {
        test: new RegExp('.(' + fileExtensions.join('|') + ')$'),
        type: 'asset/resource',
        exclude: /node_modules/,
        // loader: 'file-loader',
        // options: {
        //   name: '[name].[ext]',
        // },
      },
      {
        test: /\.html$/,
        loader: 'html-loader',
        exclude: /node_modules/,
      },
      { test: /\.(ts|tsx)$/, loader: 'ts-loader', exclude: /node_modules/ },
      {
        test: /\.(js|jsx)$/,
        use: [
          {
            loader: 'source-map-loader',
          },
          {
            loader: 'babel-loader',
          },
        ],
        exclude: /node_modules/,
      },
    ],
  },
  resolve: {
    alias: alias,
    extensions: fileExtensions
      .map((extension) => '.' + extension)
      .concat(['.js', '.jsx', '.ts', '.tsx', '.css']),
  },
  plugins: [
    new CleanWebpackPlugin({ verbose: false }),
    new webpack.ProgressPlugin(),
    // Ant Design's observer delivers popup layout updates in an animation frame.
    new webpack.NormalModuleReplacementPlugin(/^resize-observer-polyfill$/, resource => {
      if (/[\\/]rc-resize-observer[\\/]/.test(resource.context)) {
        resource.request = path.resolve(__dirname, 'src/pages/Popup/frameResizeObserver.ts');
      }
    }),
    // expose and write the allowed env vars on the compiled bundle
    new webpack.EnvironmentPlugin(['NODE_ENV']),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
          to: 'semantic-runtime/[name].[ext]',
          noErrorOnMissing: false,
        },
        { from: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', to: 'semantic-runtime/[name].[ext]' },
        { from: 'node_modules/@huggingface/transformers/LICENSE', to: 'third-party-licenses/transformers.txt' },
        { from: 'src/pages/Semantic/onnxruntime-LICENSE.txt', to: 'third-party-licenses/onnxruntime.txt' },
        {
          from: 'src/common/glass/vendor/LICENSE',
          to: 'third-party-licenses/nordify-liquid-glass.txt',
        },
        {
          from: 'src/common/glass/vendor/shuding-LICENSE',
          to: 'third-party-licenses/shuding-liquid-glass.txt',
        },
        {
          from: 'src/common/glass/vendor/glisse-LICENSE',
          to: 'third-party-licenses/glisse.txt',
        },
        {
          from: 'src/manifest.json',
          to: path.join(__dirname, 'build'),
          force: true,
          transform: function (content, path) {
            // generates the manifest file using the package.json informations
            return Buffer.from(
              JSON.stringify({
                description: process.env.npm_package_description,
                version: process.env.npm_package_version,
                ...JSON.parse(content.toString()),
              })
            );
          },
        },
      ],
    }),
    // new CopyWebpackPlugin({
    //   patterns: [
    //     {
    //       from: 'src/pages/Content/content.styles.css',
    //       to: path.join(__dirname, 'build'),
    //       force: true,
    //     },
    //   ],
    // }),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: 'src/assets/img/icon-128.png',
          to: path.join(__dirname, 'build'),
          force: true,
        },
      ],
    }),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: 'src/assets/img/icon-34.png',
          to: path.join(__dirname, 'build'),
          force: true,
        },
      ],
    }),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: 'src/_locales',
          to: path.join(__dirname, 'build', '_locales'),
          force: true,
        },
      ],
    }),
    // new HtmlWebpackPlugin({
    //   template: path.join(__dirname, 'src', 'pages', 'Newtab', 'index.html'),
    //   filename: 'newtab.html',
    //   chunks: ['newtab'],
    //   cache: false,
    // }),
    // new HtmlWebpackPlugin({
    //   template: path.join(__dirname, 'src', 'pages', 'Options', 'index.html'),
    //   filename: 'options.html',
    //   chunks: ['options'],
    //   cache: false,
    // }),
    new HtmlWebpackPlugin({
      template: path.join(__dirname, 'src', 'pages', 'Popup', 'index.html'),
      filename: 'popup.html',
      chunks: ['popup'],
      inject: 'head',
      scriptLoading: 'blocking',
      cache: false,
    }),
    new HtmlWebpackPlugin({
      template: path.join(__dirname, 'src', 'pages', 'SidePanel', 'index.html'),
      filename: 'sidepanel.html',
      chunks: ['popup'],
      inject: 'head',
      scriptLoading: 'blocking',
      cache: false,
    }),
    new HtmlWebpackPlugin({
      template: path.join(__dirname, 'src', 'pages', 'QuickSearch', 'index.html'),
      filename: 'quick-search.html',
      chunks: ['quickSearch'],
      cache: false,
    }),
    new HtmlWebpackPlugin({
      template: path.join(__dirname, 'src', 'pages', 'Semantic', 'offscreen.html'),
      filename: 'semantic-offscreen.html',
      chunks: ['semanticOffscreen'],
      hash: true,
      cache: false,
    }),
    // new HtmlWebpackPlugin({
    //   template: path.join(__dirname, 'src', 'pages', 'Devtools', 'index.html'),
    //   filename: 'devtools.html',
    //   chunks: ['devtools'],
    //   cache: false,
    // }),
    // new HtmlWebpackPlugin({
    //   template: path.join(__dirname, 'src', 'pages', 'Panel', 'index.html'),
    //   filename: 'panel.html',
    //   chunks: ['panel'],
    //   cache: false,
    // }),
  ],
  infrastructureLogging: {
    level: 'info',
  },
};

if (env.NODE_ENV === 'development') {
  options.devtool = 'cheap-module-source-map';
} else {
  options.optimization = {
    minimize: true,
    minimizer: [
      new TerserPlugin({
        extractComments: false,
      }),
    ],
  };
}

module.exports = options;
