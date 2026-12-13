import './lib/webUrl';
import { registerRootComponent } from 'expo';
import App from './App';
import { initializeCrashReporting } from './lib/crashReporting';

initializeCrashReporting();

registerRootComponent(App);
