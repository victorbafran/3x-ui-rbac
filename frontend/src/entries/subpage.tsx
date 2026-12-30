import { createRoot } from 'react-dom/client';
import 'antd/dist/reset.css';

import { readyI18n } from '@/i18n/react';
import { AntdRootConfig } from '@/i18n/AntdRootConfig';
import { LanguageManager } from '@/utils';
import GlassPage from '@/pages/sub/glass/GlassPage';
import { chooseLanguage, settleLanguage } from '@/pages/sub/glass/language';

const openedAt = Date.now();
settleLanguage();

readyI18n('subscription').then(() => {
  const root = document.getElementById('app');
  if (root) {
    createRoot(root).render(
      <AntdRootConfig>
        <GlassPage
          data={window.__SUB_PAGE_DATA__ ?? {}}
          lang={LanguageManager.getLanguage('subscription')}
          now={openedAt}
          onLangChange={chooseLanguage}
        />
      </AntdRootConfig>,
    );
  }
});
