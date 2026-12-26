# Build: docker build -f deploy/Dockerfile -t jahra-talent-management-service .
FROM golang:1.27.5-alpine AS build
WORKDIR /src
ENV GOTOOLCHAIN=local CGO_ENABLED=0
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go build -trimpath -ldflags="-s -w" -o /out/jahra-talent-management-service ./cmd/jahra-talent-management-service

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/jahra-talent-management-service /jahra-talent-management-service
USER nonroot:nonroot
EXPOSE 3740
ENTRYPOINT ["/jahra-talent-management-service"]
CMD ["serve"]
