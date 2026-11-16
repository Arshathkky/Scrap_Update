// Node.js + MongoDB REST API Client
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TOKEN_KEY = 'scrap_jwt_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T = unknown>(endpoint: string, options: RequestInit = {}): Promise<{ data: T | null; error: Error | null }> {
  const url = `${API_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
  const token = getAuthToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, {
      ...options,
      headers,
    });

    const json = await res.json().catch(() => null);

    if (!res.ok) {
      const errMsg = json?.error || `Request failed with status ${res.status}`;
      return { data: null, error: new Error(errMsg) };
    }

    return { data: json as T, error: null };
  } catch (err: unknown) {
    return { data: null, error: err instanceof Error ? err : new Error(String(err)) };
  }
}

export const api = {
  // Health
  health: async () => request<{ status: string; database: string }>('/health'),

  // Auth
  auth: {
    login: async (email: string, password: string) => {
      const res = await request<{ user: any; token: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (res.data?.token) setAuthToken(res.data.token);
      return res;
    },
    register: async (email: string, password: string, full_name: string, role: string) => {
      const res = await request<{ user: any; token: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, full_name, role }),
      });
      if (res.data?.token) setAuthToken(res.data.token);
      return res;
    },
    createUser: async (data: {
      email: string;
      password: string;
      full_name: string;
      role: string;
      permissions: string[];
      permissions_configured: boolean;
    }) => request<{ user: unknown }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    me: async () => request<{ user: any }>('/auth/me'),
    logout: () => {
      setAuthToken(null);
    },
  },

  // Suppliers
  suppliers: {
    list: async () => request<any[]>('/suppliers'),
    create: async (data: any) => request<any>('/suppliers', { method: 'POST', body: JSON.stringify(data) }),
    update: async (id: string, data: any) => request<any>(`/suppliers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: async (id: string) => request<any>(`/suppliers/${id}`, { method: 'DELETE' }),
  },

  // Vehicles
  vehicles: {
    list: async () => request<any[]>('/vehicles'),
    create: async (data: any) => request<any>('/vehicles', { method: 'POST', body: JSON.stringify(data) }),
    update: async (id: string, data: any) => request<any>(`/vehicles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: async (id: string) => request<any>(`/vehicles/${id}`, { method: 'DELETE' }),
  },

  // Scrap Items
  scrapItems: {
    list: async (activeOnly?: boolean) =>
      request<any[]>(`/scrap-items${activeOnly ? '?active=true' : ''}`),
    create: async (data: any) => request<any>('/scrap-items', { method: 'POST', body: JSON.stringify(data) }),
    update: async (id: string, data: any) => request<any>(`/scrap-items/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: async (id: string) => request<any>(`/scrap-items/${id}`, { method: 'DELETE' }),
  },

  // Transactions
  transactions: {
    list: async (params?: Record<string, string>) => {
      const query = params ? `?${new URLSearchParams(params).toString()}` : '';
      return request<any[]>(`/transactions${query}`);
    },
    get: async (id: string) => request<any>(`/transactions/${id}`),
    create: async (data: any) => request<any>('/transactions', { method: 'POST', body: JSON.stringify(data) }),
    update: async (id: string, data: any) => request<any>(`/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: async (id: string) => request<any>(`/transactions/${id}`, { method: 'DELETE' }),
  },

  // Stock
  stock: {
    movements: async () => request<any[]>('/stock/movements'),
    createMovement: async (data: any) => request<any>('/stock/movements', { method: 'POST', body: JSON.stringify(data) }),
    summary: async () => request<any[]>('/stock/summary'),
  },

  // Targets
  targets: {
    list: async (supplierId?: string) =>
      request<any[]>(`/targets${supplierId ? `?supplier_id=${supplierId}` : ''}`),
    create: async (data: any) => request<any>('/targets', { method: 'POST', body: JSON.stringify(data) }),
    update: async (id: string, data: any) => request<any>(`/targets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: async (id: string) => request<any>(`/targets/${id}`, { method: 'DELETE' }),
  },

  // Payments
  payments: {
    list: async (params?: Record<string, string>) => {
      const query = params ? `?${new URLSearchParams(params).toString()}` : '';
      return request<any[]>(`/payments${query}`);
    },
    create: async (data: any) => request<any>('/payments', { method: 'POST', body: JSON.stringify(data) }),
    update: async (id: string, data: any) => request<any>(`/payments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: async (id: string) => request<any>(`/payments/${id}`, { method: 'DELETE' }),
  },

  // Production
  production: {
    usage: async () => request<any[]>('/production/usage'),
    createUsage: async (data: any) => request<any>('/production/usage', { method: 'POST', body: JSON.stringify(data) }),
    deleteUsage: async (id: string) => request<any>(`/production/usage/${id}`, { method: 'DELETE' }),
    recipes: async () => request<any[]>('/production/recipes'),
    saveRecipe: async (data: any) => request<any>('/production/recipes', { method: 'POST', body: JSON.stringify(data) }),
    batchRuns: async () => request<any[]>('/production/batch-runs'),
    createBatchRun: async (data: any) => request<any>('/production/batch-runs', { method: 'POST', body: JSON.stringify(data) }),
  },

  // Universal collection query
  query: {
    get: async (table: string, params?: Record<string, string>) => {
      const q = params ? `?${new URLSearchParams(params).toString()}` : '';
      return request<any[]>(`/query/${table}${q}`);
    },
    insert: async (table: string, data: any) =>
      request<any>(`/query/${table}`, { method: 'POST', body: JSON.stringify(data) }),
    update: async (table: string, id: string, data: any) =>
      request<any>(`/query/${table}/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: async (table: string, id: string) =>
      request<any>(`/query/${table}/${id}`, { method: 'DELETE' }),
  },
};

