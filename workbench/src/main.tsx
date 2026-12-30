import '@fontsource-variable/libre-franklin/wght.css';
import { render } from 'preact';
import { App } from './app.js';
import './style.css';
import { applyStoredTheme } from './theme.js';

applyStoredTheme();
render(<App />, document.body);
