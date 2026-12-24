/** For browsers without WebGPU: only the interface with the page that says which browsers can show the stage. The game itself must not be loaded there, its modules use names like GPUBufferUsage at once, and those do not exist without WebGPU. */
import { UI, loadSettings } from './index';

const none = () => {}, why = 'This browser has no WebGPU.';
new UI(document.body, loadSettings(), { start: none, restart: none, resume: none, menu: none, replay: none, settings: none, fullscreen: none }, { test: true }).unsupported(why);
(window as any).__fail = why;
