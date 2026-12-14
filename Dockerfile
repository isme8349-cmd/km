FROM php:8.3-apache

RUN docker-php-ext-install pdo_sqlite \
    && a2enmod headers

WORKDIR /var/www/html
COPY . /var/www/html
RUN mkdir -p /var/www/html/data \
    && chown -R www-data:www-data /var/www/html/data \
    && chmod 775 /var/www/html/data

# The bind-mounted data directory may have different ownership on the host.
CMD ["sh", "-c", "chown -R www-data:www-data /var/www/html/data && exec apache2-foreground"]

EXPOSE 80
