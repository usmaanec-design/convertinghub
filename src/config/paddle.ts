import { initializePaddle, Paddle } from '@paddle/paddle-js';

export const getPaddleConfig = () => {
  const environment = import.meta.env.VITE_PADDLE_ENVIRONMENT;
  const clientToken = import.meta.env.VITE_PADDLE_CLIENT_TOKEN;

  // Never throw here: a missing Paddle config must not crash the pricing
  // page (a sync throw inside a React effect is caught by the ErrorBoundary
  // and shows "Something went wrong"). Return null instead so callers can
  // fall back to the static $1.00 Pro price and a clear message.
  if (!environment || (environment !== 'sandbox' && environment !== 'production')) {
    console.warn(
      '[Paddle Configuration] VITE_PADDLE_ENVIRONMENT is missing or invalid. Set VITE_PADDLE_ENVIRONMENT=production (or sandbox) to enable checkout.'
    );
    return null;
  }

  if (!clientToken) {
    console.warn(
      '[Paddle Configuration] VITE_PADDLE_CLIENT_TOKEN is missing. Set VITE_PADDLE_CLIENT_TOKEN (starting with "live_" for production or "test_" for sandbox) to enable checkout.'
    );
    return null;
  }

  return {
    environment: environment as 'sandbox' | 'production',
    token: clientToken
  };
};

let paddleInstancePromise: Promise<Paddle | undefined> | null = null;

export const getPaddleInstance = (paddleCustomerId?: string): Promise<Paddle | undefined> => {
  if (paddleInstancePromise && !paddleCustomerId) {
    return paddleInstancePromise;
  }

  const config = getPaddleConfig();
  if (!config) {
    // Paddle is not configured in this build: resolve undefined so the
    // pricing page falls back to its static price instead of crashing.
    return Promise.resolve(undefined);
  }
  const { environment, token } = config;

  const options: any = {
    environment,
    token,
    eventCallback: (event: any) => {
      console.log('[Paddle Event Callback]:', event?.name, event);
    }
  };

  if (paddleCustomerId && paddleCustomerId.startsWith('ctm_')) {
    options.pwCustomer = { id: paddleCustomerId };
  }

  const promise = initializePaddle(options);
  if (!paddleCustomerId) {
    paddleInstancePromise = promise;
  }

  return promise;
};
