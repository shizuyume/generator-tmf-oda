# Build: docker build -f deploy/Dockerfile -t product-catalog-service .
FROM golang:1.23.3-alpine AS build
WORKDIR /src
ENV GOTOOLCHAIN=local CGO_ENABLED=0
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go build -trimpath -ldflags="-s -w" -o /out/product-catalog-service ./cmd/product-catalog-service

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/product-catalog-service /product-catalog-service
USER nonroot:nonroot
EXPOSE 3620
ENTRYPOINT ["/product-catalog-service"]
CMD ["serve"]
