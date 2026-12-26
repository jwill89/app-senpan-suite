import { createMemoryHistory, createRouter, type Router } from 'vue-router'

/** A router off the address bar with the routes a component links to, by name; each takes an id. */
export function memoryRouter(...names: string[]): Router {
  return createRouter({
    history: createMemoryHistory(),
    routes: names.map((name) => ({
      path: `/${name}/:id?`,
      name,
      component: { template: '<div />' },
    })),
  })
}
