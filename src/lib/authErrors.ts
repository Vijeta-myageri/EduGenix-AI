export interface FormattedAuthError {
  title: string;
  message: string;
  isFirebaseConfigIssue?: boolean;
  actionHint?: string;
  consoleUrl?: string;
}

export function formatAuthError(error: any, projectId: string = 'clear-processor-qrrhs'): FormattedAuthError {
  const code = error?.code || '';
  const rawMessage = error?.message || String(error || '');

  // Critical Diagnosis: auth/operation-not-allowed
  if (code === 'auth/operation-not-allowed' || rawMessage.includes('operation-not-allowed')) {
    return {
      title: 'Email/Password Authentication Disabled in Firebase Console',
      message: 'Firebase rejected the authentication request because the Email/Password sign-in provider is disabled in your Firebase project configuration.',
      isFirebaseConfigIssue: true,
      actionHint: 'To resolve this: Open your Firebase Console → Authentication → Sign-in method, click "Email/Password", toggle "Enable", and click "Save".',
      consoleUrl: `https://console.firebase.google.com/project/${projectId}/authentication/providers`,
    };
  }

  if (code.includes('token-service-api-has-not-been-used') || rawMessage.includes('token-service-api-has-not-been-used')) {
    return {
      title: 'Token Service API Not Enabled in Google Cloud',
      message: 'The Token Service API (securetoken.googleapis.com) is currently disabled in your Google Cloud project.',
      isFirebaseConfigIssue: true,
      actionHint: 'Enable the Token Service API in Google Cloud Console and wait a minute for propagation.',
      consoleUrl: 'https://console.developers.google.com/apis/api/securetoken.googleapis.com/overview?project=867333520913',
    };
  }

  if (code === 'auth/email-already-in-use') {
    return {
      title: 'Email Already Registered',
      message: 'An institutional account is already registered with this email address. Please sign in with your password or use password reset.',
    };
  }

  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return {
      title: 'Invalid Email or Password',
      message: 'The email address or password entered does not match our records. Students: use your registered Email ID and your USN (e.g., 2BA22IS123) as your initial password. HOD/Faculty: verify your password or click "Forgot password?" to reset.',
    };
  }

  if (code === 'auth/weak-password') {
    return {
      title: 'Password Too Short',
      message: 'The password must be at least 6 characters in length to meet institutional security compliance.',
    };
  }

  if (code === 'auth/invalid-email') {
    return {
      title: 'Invalid Email Format',
      message: 'Please provide a valid institutional email address (e.g., hod.aiml@becbgk.edu).',
    };
  }

  if (code === 'auth/too-many-requests') {
    return {
      title: 'Access Temporarily Restricted',
      message: 'Access has been temporarily restricted due to repeated unsuccessful login attempts. Please reset your password or retry shortly.',
    };
  }

  if (code === 'auth/network-request-failed') {
    return {
      title: 'Network Communication Error',
      message: 'Unable to reach Firebase Authentication servers. Please check your internet connectivity.',
    };
  }

  return {
    title: 'Authentication Error',
    message: rawMessage || 'An unexpected authentication error occurred. Please verify your connection and credentials.',
  };
}
