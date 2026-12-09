import { describe, expect, it } from 'vitest';
import { AHCP_API_BASE_URL, apiUrl, publicApiUrl } from './api.config';

describe('API URL configuration', () => {
  const baseUrl = 'http://116.203.172.106:8084/centrum_test/public';

  it('uses the configured public API base for regular API URLs', () => {
    expect(AHCP_API_BASE_URL).toBe(baseUrl);
    expect(apiUrl('/leave-application-list')).toBe(`${baseUrl}/api/leave-application-list`);
  });

  it('does not duplicate the public path when building public API URLs', () => {
    expect(publicApiUrl('/employee-profile-list')).toBe(`${baseUrl}/api/employee-profile-list`);
    expect(publicApiUrl('workstation-list', AHCP_API_BASE_URL))
      .toBe(`${baseUrl}/api/workstation-list`);
  });

  it('adds the public path to an explicit backend root', () => {
    expect(publicApiUrl('workstation-list', '/centrum-api'))
      .toBe('/centrum-api/public/api/workstation-list');
  });
});
