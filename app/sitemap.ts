import type { MetadataRoute } from 'next';
import { SITE_URL } from './lib/site.ts';

// 공개 페이지는 홈 하나뿐이고 게임은 모두 홈 안에서 열린다.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/`, changeFrequency: 'weekly', priority: 1 }];
}
