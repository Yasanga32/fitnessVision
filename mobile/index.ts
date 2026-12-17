import { registerRootComponent } from 'expo';

import { initializeNativeWorkoutStorage } from './src/workouts/registerNativeWorkoutStorage';
import { initializeNativeDatasetStorage } from './src/dataset/registerNativeDatasetStorage';
import App from './App';

// Register durable native AsyncStorage and Expo FileSystem before App mounts or hydrates
initializeNativeWorkoutStorage();
initializeNativeDatasetStorage();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
