/** WGSL of the windscreen for the pass that draws it: maps of the pane + glass.wgsl. Uses only @group(2); bind group and layout come from the class Rain. */
import { SURFACE_WGSL } from './surface';
import code from './glass.wgsl?raw';
export const GLASS_WGSL = SURFACE_WGSL + code;
