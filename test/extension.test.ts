import { describe, expect, it } from 'vitest';
import { sameSite } from '../extension/src/session';

describe('extensión: dominio exacto', () => {
  it('completa en el mismo sitio, con o sin www', () => {
    expect(sameSite('booking.com', 'https://www.booking.com/login')).toBe(true);
    expect(sameSite('https://accounts.google.com', 'https://accounts.google.com/signin')).toBe(true);
  });
  it('no completa en sitios parecidos ni en subdominios distintos', () => {
    expect(sameSite('booking.com', 'https://booking.com.login-seguro.net/')).toBe(false);
    expect(sameSite('booking.com', 'https://bookinq.com/')).toBe(false);
    expect(sameSite('accounts.google.com', 'https://google.com/')).toBe(false);
    expect(sameSite('paypal.com', 'https://paypal.com.evil.io/')).toBe(false);
  });
  it('no completa sin https (salvo localhost para pruebas)', () => {
    expect(sameSite('booking.com', 'http://booking.com/')).toBe(false);
    expect(sameSite('localhost', 'http://localhost:4177/login.html')).toBe(true);
  });
  it('no completa si la cuenta no tiene dirección o la pestaña no es una página web', () => {
    expect(sameSite('', 'https://booking.com/')).toBe(false);
    expect(sameSite('booking.com', 'chrome://settings')).toBe(false);
  });
});
