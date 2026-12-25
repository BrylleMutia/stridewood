import { router } from 'expo-router';
import React from 'react';

import { FeedbackForm } from '../components/feedback/FeedbackForm';

/** Opened straight from a link there is no screen to go back to. */
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

/** Write to the owner (#279; from Profile → Settings). */
export default function FeedbackScreen() {
  return <FeedbackForm onClose={goBack} />;
}
