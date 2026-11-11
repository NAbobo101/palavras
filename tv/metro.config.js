const path = require('path');
const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

// O app importa as regras de ../shared e os pacotes de ../packs: o Metro precisa enxergar a raiz
// do repositório. Os node_modules continuam sendo só os do app (tv/node_modules).
const root = path.resolve(__dirname, '..');

const config = {
  watchFolders: [path.join(root, 'shared'), path.join(root, 'packs')],
  resolver: {
    nodeModulesPaths: [path.join(__dirname, 'node_modules')],
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
