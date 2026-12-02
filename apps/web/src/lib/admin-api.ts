import { apiRequest, ApiError } from './api';

export async function adminRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await apiRequest<T>(path, init);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && typeof window !== 'undefined')
      window.dispatchEvent(new Event('admin-session-expired'));
    throw error;
  }
}
