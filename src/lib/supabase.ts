// Node.js + MongoDB Client Bridge
// This provides seamless compatibility with the Node.js + MongoDB backend,
// mapping all data queries to Express REST endpoints with fallback support.

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TOKEN_KEY = 'scrap_jwt_token';
const AUTH_USER_KEY = 'scrap_mongo_auth_user';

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

class QueryBuilder {
  private table: string;
  private filters: Record<string, any> = {};
  private sortField: string | null = null;
  private sortAsc = true;
  private limitCount: number | null = null;
  private isSingle = false;
  private isMaybeSingle = false;
  private pendingAction: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  private actionPayload: any = null;
  private selectColumns: string | null = null;

  constructor(table: string) {
    this.table = table === 'profiles' ? 'users' : table;
  }

  select(columns = '*') {
    this.selectColumns = columns;
    if (this.pendingAction === 'select') {
      return this;
    }
    return this;
  }

  eq(column: string, value: any) {
    const key = column === 'id' ? 'id' : column;
    this.filters[key] = value;
    return this;
  }

  neq(column: string, value: any) {
    this.filters[`${column}__neq`] = value;
    return this;
  }

  in(column: string, values: any[]) {
    this.filters[`${column}__in`] = values.join(',');
    return this;
  }

  order(column: string, { ascending = true }: { ascending?: boolean } = {}) {
    this.sortField = column;
    this.sortAsc = ascending;
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  single() {
    this.isSingle = true;
    return this.execute();
  }

  maybeSingle() {
    this.isMaybeSingle = true;
    return this.execute();
  }

  insert(data: any) {
    this.pendingAction = 'insert';
    this.actionPayload = data;
    return this;
  }

  upsert(data: any) {
    this.pendingAction = 'upsert';
    this.actionPayload = data;
    return this;
  }

  update(data: any) {
    this.pendingAction = 'update';
    this.actionPayload = data;
    return this;
  }

  delete() {
    this.pendingAction = 'delete';
    return this;
  }

  // Thenable for await chaining
  then(onfulfilled?: (value: any) => any, onrejected?: (reason: any) => any) {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<{ data: any; error: any }> {
    const token = getAuthToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      if (this.pendingAction === 'select') {
        const queryParams = new URLSearchParams();
        for (const [k, v] of Object.entries(this.filters)) {
          queryParams.append(k, String(v));
        }
        if (this.sortField) {
          queryParams.append('__sort', `${this.sortField}:${this.sortAsc ? 'asc' : 'desc'}`);
        }
        if (this.limitCount) {
          queryParams.append('__limit', String(this.limitCount));
        }

        const url = `${API_BASE}/query/${this.table}${queryParams.toString() ? `?${queryParams.toString()}` : ''}`;
        const res = await fetch(url, { headers });
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          return { data: null, error: { message: errData?.error || `HTTP error ${res.status}` } };
        }

        const json = await res.json();
        let result = json;

        if (this.isSingle) {
          result = Array.isArray(json) ? (json[0] || null) : json;
          if (!result) return { data: null, error: { message: 'Row not found' } };
        } else if (this.isMaybeSingle) {
          result = Array.isArray(json) ? (json[0] || null) : json;
        }

        return { data: result, error: null };
      }

      if (this.pendingAction === 'insert') {
        const url = `${API_BASE}/query/${this.table}`;
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(this.actionPayload),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          return { data: null, error: { message: json?.error || `Insert failed` } };
        }

        let result = json;
        if (this.isSingle) {
          result = Array.isArray(json) ? (json[0] || null) : json;
        } else if (this.isMaybeSingle) {
          result = Array.isArray(json) ? (json[0] || null) : json;
        }

        return { data: result, error: null };
      }

      if (this.pendingAction === 'upsert' || this.pendingAction === 'update') {
        const targetId = this.filters.id || this.actionPayload?.id;
        const url = targetId ? `${API_BASE}/query/${this.table}/${targetId}` : `${API_BASE}/query/${this.table}`;
        const method = targetId ? 'PUT' : 'POST';

        const res = await fetch(url, {
          method,
          headers,
          body: JSON.stringify(this.actionPayload),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          return { data: null, error: { message: json?.error || `Update failed` } };
        }

        let result = json;
        if (this.isSingle) {
          result = Array.isArray(json) ? (json[0] || null) : json;
        } else if (this.isMaybeSingle) {
          result = Array.isArray(json) ? (json[0] || null) : json;
        }

        return { data: result, error: null };
      }

      if (this.pendingAction === 'delete') {
        const targetId = this.filters.id;
        if (!targetId) {
          return { data: null, error: { message: 'Delete requires an id filter' } };
        }
        const url = `${API_BASE}/query/${this.table}/${targetId}`;
        const res = await fetch(url, {
          method: 'DELETE',
          headers,
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          return { data: null, error: { message: json?.error || `Delete failed` } };
        }
        return { data: json, error: null };
      }

      return { data: null, error: null };
    } catch (networkErr: unknown) {
      const message = networkErr instanceof Error ? networkErr.message : String(networkErr);
      console.error(`[Node.js API] Request failed for table ${this.table}:`, message);
      return { data: null, error: { message } };
    }
  }
}

// Auth State Subscriptions
type AuthListener = (event: string, session: any) => void;
const authListeners: AuthListener[] = [];

function notifyAuthChange(event: string, session: any) {
  authListeners.forEach((fn) => {
    try {
      fn(event, session);
    } catch (e) {
      // ignore
    }
  });
}

// Client Export
export const supabase = {
  from: (table: string) => new QueryBuilder(table),

  auth: {
    async getSession() {
      const token = getAuthToken();
      const storedUser = localStorage.getItem(AUTH_USER_KEY);
      if (!token || !storedUser) {
        return { data: { session: null } };
      }
      try {
        const user = JSON.parse(storedUser);
        return {
          data: {
            session: {
              access_token: token,
              user: {
                id: user.id,
                email: user.email,
                user_metadata: { full_name: user.full_name, role: user.role },
              },
            },
          },
        };
      } catch {
        return { data: { session: null } };
      }
    },

    async signInWithPassword({ email, password }: { email: string; password: string }) {
      try {
        const res = await fetch(`${API_BASE}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const json = await res.json();
        if (!res.ok) {
          return { data: null, error: { message: json?.error || 'Invalid credentials' } };
        }

        setAuthToken(json.token);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(json.user));

        const session = {
          access_token: json.token,
          user: {
            id: json.user.id,
            email: json.user.email,
            user_metadata: { full_name: json.user.full_name, role: json.user.role },
          },
        };

        notifyAuthChange('SIGNED_IN', session);
        return { data: { user: session.user, session }, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err.message || 'Network error' } };
      }
    },

    async signUp({
      email,
      password,
      options,
    }: {
      email: string;
      password: string;
      options?: { data?: { full_name?: string; role?: string } };
    }) {
      try {
        const res = await fetch(`${API_BASE}/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            full_name: options?.data?.full_name || email.split('@')[0],
            role: options?.data?.role || 'scrap_controller',
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          return { data: null, error: { message: json?.error || 'Registration failed' } };
        }

        setAuthToken(json.token);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(json.user));

        const session = {
          access_token: json.token,
          user: {
            id: json.user.id,
            email: json.user.email,
            user_metadata: { full_name: json.user.full_name, role: json.user.role },
          },
        };

        notifyAuthChange('SIGNED_IN', session);
        return { data: { user: session.user, session }, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err.message || 'Network error' } };
      }
    },

    async signOut() {
      setAuthToken(null);
      localStorage.removeItem(AUTH_USER_KEY);
      notifyAuthChange('SIGNED_OUT', null);
      return { error: null };
    },

    onAuthStateChange(callback: (event: string, session: any) => void) {
      authListeners.push(callback);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              const idx = authListeners.indexOf(callback);
              if (idx > -1) authListeners.splice(idx, 1);
            },
          },
        },
      };
    },
  },
};
