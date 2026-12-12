import './profile';
import './player';
import './mount';
import { installNavigation } from './navigation';

if (window === top && location.hostname === 'zeta-ai.io') installNavigation();
