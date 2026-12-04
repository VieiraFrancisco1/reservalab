import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { Firestore } from '@google-cloud/firestore';
import { ExternalAccountClient, GoogleAuth } from 'google-auth-library';
import { getVercelOidcToken } from '@vercel/oidc';
import { firebaseConfig } from '../dist/firebase-config.mjs';

let services;

export function getFirebaseServices() {
  if (services) return services;
  const { projectId, messagingSenderId: projectNumber } = firebaseConfig;
  const { RESERVALAB_FIREBASE_SERVICE_ACCOUNT: serviceAccount, RESERVALAB_FIREBASE_IDENTITY_PROVIDER: provider } = process.env;
  const providerPrefix = `projects/${projectNumber}/locations/global/workloadIdentityPools/`;
  if (!serviceAccount?.endsWith(`@${projectId}.iam.gserviceaccount.com`) || !provider?.startsWith(providerPrefix)) {
    return null;
  }
  const identity = ExternalAccountClient.fromJSON({
    type: 'external_account',
    audience: `//iam.googleapis.com/${provider}`,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${serviceAccount}:generateAccessToken`,
    subject_token_supplier: { getSubjectToken: () => getVercelOidcToken() },
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  });
  const credential = {
    async getAccessToken() {
      const { token } = await identity.getAccessToken();
      return {
        access_token: token,
        expires_in: Math.max(1, Math.floor((identity.credentials.expiry_date - Date.now()) / 1000)),
      };
    },
  };
  const firebase = initializeApp({ projectId, credential }, 'reservalab');
  services = {
    auth: getAuth(firebase),
    db: new Firestore({ projectId, preferRest: true, auth: new GoogleAuth({ projectId, authClient: identity }) }),
  };
  return services;
}
