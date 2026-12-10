interface Section {
  title: string;
  body: string;
}

export interface Dictionary {
  home: {
    subtitle: string;
    techBlog: string;
    techBlogSub: string;
    profile: string;
    profileSub: string;
    oss: string;
    ossSub: string;
    gallery: string;
    gallerySub: string;
  };
  nav: {
    techBlog: string;
    gallery: string;
  };
  footer: {
    privacyPolicy: string;
    disclaimer: string;
  };
  meta: {
    siteDescription: string;
    articleList: (prefix: string) => string;
    articleListPage: (prefix: string, page: number | string) => string;
    articleListDescription: (prefix: string, page: number | string) => string;
    tagArticleList: (tag: string) => string;
    tagArticleListPage: (tag: string, page: number | string) => string;
    tagArticleListDescription: (tag: string, page: number | string) => string;
    tagList: (prefix: string) => string;
    tagListDescription: (prefix: string) => string;
    tagNetwork: (prefix: string) => string;
    tagNetworkDescription: (prefix: string) => string;
    search: string;
    searchDescription: string;
  };
  search: {
    placeholder: string;
  };
  disclaimer: {
    title: string;
    subtitle: string;
    effectiveDate: string;
    sections: Section[];
  };
  privacyPolicy: {
    title: string;
    subtitle: string;
    effectiveDate: string;
    sections: Section[];
  };
  profile: {
    title: string;
    subtitle: string;
    description: string;
    biography: string;
    biographyParagraphs: string[];
    employment: string;
    education: string;
    publications: string;
    funding: string;
    present: string;
  };
  post: {
    archiveWarning: string;
    draftWarning: string;
    aiGeneratedWarning: string;
    githubIssuePrompt: string;
    readNext: string;
  };
  oss: {
    title: string;
    subtitle: string;
    description: string;
    homepage: string;
    moreOnGithub: string;
  };
  gallery: {
    title: string;
    subtitle: string;
    description: string;
    /** Notice shown on a gallery page whose body is written in another language. */
    contentLanguageNotice: string;
    backToGallery: string;
  };
}
