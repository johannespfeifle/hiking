// The background location task must be registered before the UI loads, because
// iOS can relaunch the app in the background to deliver GPS points.
import './src/services/recording';
import 'expo-router/entry';
