module.exports = {
    dependency: {
        platforms: {
            kepler: {
                "autolink": {
                    "HostServer": {
                        "libraryName": "libHostServer.so",
                        "linkDynamic": true,
                        "provider": "application",
                        "components": [],
                        "turbomodules": [
                            "HostServer"
                        ]
                    }
                }
            },
        },
    },
};