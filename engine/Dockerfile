# Built from the repository root: the engine runs the reference server modules in place.
FROM node:24-slim
WORKDIR /app
COPY engine/package.json engine/package-lock.json engine/
RUN cd engine && npm ci --omit=dev
COPY engine/src/ engine/src/
COPY Notch-Demo/shared/ Notch-Demo/shared/
COPY engine/schemas/ engine/schemas/
COPY reference/tilwa/package.json reference/tilwa/tsconfig.json reference/tilwa/
COPY reference/tilwa/src/ reference/tilwa/src/
COPY reference/tilwa/pilot/ reference/tilwa/pilot/
WORKDIR /app/engine
CMD ["npm", "start"]
