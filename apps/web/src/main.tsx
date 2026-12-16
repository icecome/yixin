/**
 * Web 入口。
 */
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';

import './styles/tokens.css';
import './styles/reset.css';
import './styles/global.css';
import './styles/notes-theme.css';

import { queryClient } from './lib/query-client';
import { router } from './routes';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('未找到 #root 挂载点');
}

ReactDOM.createRoot(container).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
);
