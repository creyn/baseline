import example from '../../../contracts/examples/api.v1.review-response.json';
import type { ReviewResponse } from '../api/types';

// Task 2.4 (zod parse of the examples) replaces this cast.
// Static data until the mock API replaces it. It is the contract's own example, so the screen
// shows exactly what the contract promises. The JSON widens its literals to string, hence the cast.
export const reviewResponse = example as unknown as ReviewResponse;
