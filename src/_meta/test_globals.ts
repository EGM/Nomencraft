// This file defines and initializes the global mock grid for tests.

// 1. Declare the global for TypeScript

/** Global vars for testing purposes. */
declare global {
	/** Global var for testing purposes. */
	var __MOCK_GRID__: string[][];
}

// 2. Initialize it at runtime
globalThis.__MOCK_GRID__ = [];

// 3. Make this file a module
export {};
