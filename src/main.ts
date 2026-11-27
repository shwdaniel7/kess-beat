import { mount } from 'svelte';
import '@fontsource/orbitron/700.css';
import '@fontsource/orbitron/900.css';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import '@fontsource/permanent-marker/400.css';
import '@fontsource/caveat/600.css';
import App from './App.svelte';
import './app.css';

const target = document.getElementById('app');
if (!target) throw new Error('#app não encontrado');

export default mount(App, { target });
