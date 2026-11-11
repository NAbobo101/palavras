import {AppRegistry, LogBox} from 'react-native';
import {TvRoot} from './src/TvRoot';
import {name as appName} from './app.json';

LogBox.ignoreAllLogs();

AppRegistry.registerComponent(appName, () => TvRoot);
