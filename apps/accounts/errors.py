from rest_framework.exceptions import APIException


class ForbiddenField(APIException):
    status_code = 400
    default_code = "forbidden_field"


class EraseServiceUnavailable(APIException):
    status_code = 503
    default_code = "service_unavailable"
    default_detail = "Learning data erasure is temporarily unavailable."
