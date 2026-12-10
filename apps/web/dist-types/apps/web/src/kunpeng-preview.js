import { jsx as _jsx } from "react/jsx-runtime";
import ReactDOM from 'react-dom/client';
import { KunpengScene } from './components/KunpengScene/KunpengScene';
import './styles/tokens.css';
const c = document.getElementById('root');
if (c === null)
    throw new Error('no root');
ReactDOM.createRoot(c).render(_jsx(KunpengScene, {}));
