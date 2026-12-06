import example from '../../../contracts/examples/api.v1.review-response.json';
import { ReviewResponse } from '../api/schemas';

// The contract's own example, parsed with the schema. It feeds the component tests and the mock
// API, so they show exactly what the contract promises. A parse error here means the example and
// the schema have drifted apart.
export const reviewResponse = ReviewResponse.parse(example);
