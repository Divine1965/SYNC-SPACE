import api from './api.js';

export async function register(payload) {
  return (await api.post('/auth/register', payload)).data;
}

export async function login(payload) {
  return (await api.post('/auth/login', payload)).data;
}

export async function getCurrentUser() {
  return (await api.get('/auth/me')).data;
}

export async function logout() {
  return (await api.post('/auth/logout')).data;
}
