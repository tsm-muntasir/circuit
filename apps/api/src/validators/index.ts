// Request schemas live in @eee/schemas so the web app validates with the same rules.
// Route-specific request schemas are re-exported here as endpoints are added.
export { paginationQuerySchema } from '@eee/schemas';
