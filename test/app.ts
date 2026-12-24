import { App } from '../src/app/app';
import { readParams } from '../src/app/params';
new App(document.getElementById('view') as HTMLCanvasElement, readParams()).start();
