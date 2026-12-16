import { registerRootComponent } from 'expo';

import { initializeNativeWorkoutStorage } from './src/workouts/registerNativeWorkoutStorage';
import App from './App';

// Register durable native AsyncStorage before App mounts or hydrates workouts
initializeNativeWorkoutStorage();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
