FROM node:24-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.25-alpine AS server
WORKDIR /src/server
COPY server/go.mod server/*.go ./
COPY --from=web /src/server/dist ./dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /sound-send .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /sound-send /sound-send
EXPOSE 8080
ENTRYPOINT ["/sound-send"]
