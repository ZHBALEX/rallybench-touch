/** Entry of the page. Everything else is in src/app; the parameters of the address (?film=150, ?auto=1&s=200, …) are described in src/app/params.ts. */
import { App } from './app/app';
import { readParams } from './app/params';

new App(document.getElementById('view') as HTMLCanvasElement, readParams()).start();
